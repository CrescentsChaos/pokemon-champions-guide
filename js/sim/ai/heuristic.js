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
    const DANGER = 0.35;
    // Board changes are measured in fractions of a Pokemon's current HP,
    // expected KOs, and turns of speed control. Legacy move scores use 100
    // points per HP fraction at the boundary.
    const boardValue = (d) => {
        const ctx = d.ctx;
        if (!ctx) return 100 * ((d.hp || 0) + 0.65 * (d.ko || 0) + 0.2 * (d.speedTurns || 0) + (d.tempo || 0));
        const b = ctx.battle, own = b.sides[ctx.me].bring.filter((m) => !m.fainted).length;
        const foe = Math.max(0, b.sides[ctx.foeSide].bring.filter((m) => !m.fainted).length);
        const behind = own < foe ? 1 : own > foe ? -1 : 0;
        let hpWeight = 1 + 0.12 * behind;
        const mon = d.mon;
        if (mon) {
            const roleWorth = mon.side === ctx.me
                ? Math.max(0.75, Math.min(1.35, worth(ctx, mon)))
                : Math.max(0.85, Math.min(1.25, 1 + 0.08 * ((ctx.foes.find((f) => f.uid === mon.uid) || {}).danger || 0)));
            hpWeight *= roleWorth;
            const foeView = mon.side === ctx.me ? null : ctx.foes.find((f) => f.uid === mon.uid);
            const moves = mon.side === ctx.me ? mon.moves.map((m) => m.rec) : [...((foeView || {}).kn || { moves: new Set() }).moves].map((name) => ctx.data.move(name)).filter(Boolean);
            const priorityThreat = foeView
                ? moves.some((m) => (m.priority || 0) > 0 && isDamaging(m))
                : moves.some((m) => prioOf(ctx, mon, m) > 0 && isDamaging(m));
            if (hpFrac(mon) <= 0.25 && priorityThreat) hpWeight *= 1.2;
        }
        let koWeight = 0.65 + (behind > 0 ? 0.22 : behind < 0 ? -0.08 : 0) + (foe <= 2 ? 0.12 : 0);
        if (mon && d.ko && ((mon.side === ctx.foeSide && foe <= 1) || (mon.side === ctx.me && own <= 1))) koWeight = Math.max(koWeight, 2.2);
        const liveFoes = Math.max(1, ctx.foes.length), speedWeight = 0.2 * Math.min(1.5, 0.65 + 0.22 * liveFoes);
        return 100 * ((d.hp || 0) * hpWeight + (d.ko || 0) * koWeight + (d.speedTurns || 0) * speedWeight + (d.tempo || 0));
    };
    const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const STATE = new WeakMap(); // battle -> knowledge gathered from the public log
    const GENERIC = new WeakMap(); // data -> generic attack lookup
    let USAGE_MODEL = null;
    function setUsageModel(model) { USAGE_MODEL = model || null; }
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
    const OHKO_MOVES = new Set(['fissure', 'sheercold', 'guillotine', 'horndrill']);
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
        const ab = norm(ability); const P = { setter: null, setterStrength: 0, deps: { rain: 0, sun: 0, sand: 0, snow: 0 }, anti: { rain: 0, sun: 0, sand: 0, snow: 0 }, util: 0, utilExtra: 0, swim: SWIM[ab] || null, prank: ab === 'prankster', hosp: ab === 'hospitality', fo: false, tw: false, tr: false, redirect: false, disrupt: false };
        if (SETTER_ABILITY[ab]) { P.setter = SETTER_ABILITY[ab]; P.setterStrength = 1; }
        const ad = WX_ABILITY[ab]; if (ad) Object.keys(ad).forEach((w) => { P.deps[w] += ad[w]; });
        let water = 0, fire = 0, util = 0, extra = 0; const seenAcc = new Set();
        const ua = UTIL_ABILITY[ab]; if (ua) { util += ua[0]; if (!ua[1]) extra += ua[0]; }
        (recs || []).forEach((r) => {
            if (!r) return; const k = norm(r.name); let inf = null; try { inf = b.moveInfo(r); } catch (e) { inf = null; }
            const e = (inf && inf.eff) || {}, h = (inf && inf.hand) || {}; const status = r.damage_class === 'Status' || r.power == null;
            if (k === 'fakeout') P.fo = true;
            if (k === 'tailwind') P.tw = true;
            if (k === 'trickroom') P.tr = true;
            if (k === 'followme' || k === 'ragepowder') P.redirect = true;
            if (['taunt', 'encore', 'willowisp', 'thunderwave', 'spore', 'partingshot'].includes(k)) P.disrupt = true;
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
        const triggers = (t.match(/\b(?:when|whenever|if|while|after|upon)\b/gi) || []).length;
        // Only infer simple, single-trigger descriptions. Complex abilities stay unknown instead of
        // being turned into confident but incorrect entry/drop mechanics.
        if (t && t.length <= 180 && triggers <= 1 && !/[;.!?].+[.!?]/.test(t) && !/\b(?:also|instead|unless|except|either|both|and then)\b/i.test(t)) {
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
        if (!mon.mega && !mon.primal) {
            const f = (mon.item && data.primalFormeFor && data.primalFormeFor(mon.baseRec.Name, mon.item))
                || (mon.item && data.megaFormeFor(mon.baseRec.Name, mon.item))
                || (data.moveMegaFormeFor && data.moveMegaFormeFor(mon.baseRec.Name, mon.moves));
            const a = f && (Array.isArray(f.Ability) ? f.Ability[0] : f.Ability);
            if (a) return a;
        }
        return mon.ability;
    }
    /** Profile of an opposing species from PUBLIC data only: ability list (each equally likely) and move pool. Never reads its real ability or moves. */
    function speciesProfile(sp, data) {
        const list = (Array.isArray(sp.Ability) ? sp.Ability : [sp.Ability]).filter(Boolean), n = Math.max(1, list.length);
        const P = { setter: null, setterStrength: 0, deps: { rain: 0, sun: 0, sand: 0, snow: 0 }, anti: { rain: 0, sun: 0, sand: 0, snow: 0 }, util: 0, utilExtra: 0, swim: null, role: 0, fo: false, tw: false, tr: false, redirect: false, disrupt: false };
        const w = {}; P.entry = null; P.entryP = 0; list.forEach((a) => { const k = norm(a); const ed = entryDropOf(data, a); if (ed) { P.entry = Object.assign(P.entry || {}, ed); P.entryP = 0.85; } /* a species with an Intimidate-style ability almost always runs it */ if (SETTER_ABILITY[k]) w[SETTER_ABILITY[k]] = (w[SETTER_ABILITY[k]] || 0) + 1 / n; const d = WX_ABILITY[k]; if (d) Object.keys(d).forEach((x) => { P.deps[x] += d[x] / n; }); if (k === 'intimidate') P.role += 9 / n; if (SWIM[k]) P.swim = SWIM[k]; });
        Object.keys(w).forEach((x) => { if (w[x] > P.setterStrength) { P.setter = x; P.setterStrength = Math.max(w[x], 0.85); } }); // likewise for a weather ability
        if (!FLAGS.weather) { P.setter = null; P.setterStrength = 0; P.swim = null; WX_NAMES.forEach((x) => { P.deps[x] = 0; }); }
        const pool = sp._poolKeys || (sp._poolKeys = new Set((sp.Moves || []).map(norm))), has = (k) => pool.has(k);
        P.fo = has('fakeout'); P.tw = has('tailwind'); P.tr = has('trickroom'); P.redirect = has('followme') || has('ragepowder');
        P.disrupt = ['taunt', 'encore', 'willowisp', 'thunderwave', 'spore', 'partingshot'].some(has);
        P.role += 0.55 * ((P.fo ? 14 : 0) + (P.tw ? 12 : 0) + (P.tr ? 8 : 0) + (P.redirect ? 11 : 0)) + 6 * P.setterStrength;
        P.role += 0.5 * (has('electroshot') ? 3 : 0); return P;
    }
    /** Entry drop a foe lead pair brings: { map: {stat: stages}, p: chance at least one of them runs it } or null. */
    function entryOf(profs) {
        let map = null, miss = 1; profs.forEach((pr) => { if (pr.entry) { map = Object.assign(map || {}, pr.entry); miss *= 1 - pr.entryP; } });
        return map ? { map, p: 1 - miss } : null;
    }
    const COMBINATIONS = new Map();
    function comboIndices(n, k) {
        if (!Number.isInteger(k) || k < 0 || k > n) return [];
        const key = n + ',' + k;
        if (COMBINATIONS.has(key)) return COMBINATIONS.get(key);
        const rows = [];
        (function visit(start, row) {
            if (row.length === k) { rows.push(Object.freeze(row.slice())); return; }
            for (let i = start; i <= n - (k - row.length); i++) { row.push(i); visit(i + 1, row); row.pop(); }
        })(0, []);
        Object.freeze(rows);
        if (rows.length <= 4096) { if (COMBINATIONS.size >= 32) COMBINATIONS.clear(); COMBINATIONS.set(key, rows); }
        return rows;
    }
    function combos(arr, k) { return comboIndices(arr.length, k).map((row) => row.map((i) => arr[i])); }
    function leadPairTags(profs) {
        const tags = { speed: false, redirect: false, disruption: false, weather: [], bonus: 0 };
        profs.forEach((p) => {
            tags.speed ||= !!(p.tw || p.tr); tags.redirect ||= !!p.redirect;
            tags.disruption ||= !!(p.fo || p.disrupt);
            if (p.setter && !tags.weather.includes(p.setter)) tags.weather.push(p.setter);
        });
        for (let i = 0; i < profs.length; i++) for (let j = 0; j < profs.length; j++) {
            if (i === j) continue;
            const p = profs[i], q = profs[j], off = q.off >= 105;
            if (p.fo && off) tags.bonus += 14;
            if ((p.tw || p.tr) && off) tags.bonus += 10;
            if (p.redirect && off) tags.bonus += 10;
            if (p.disrupt && off) tags.bonus += 3;
            if (p.setter && q.deps && (q.deps[p.setter] || 0) >= 0.4) tags.bonus += 8;
        }
        return tags;
    }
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
        const popCoverage = infos.filter((x) => x.pop > 0).length / Math.max(1, infos.length);
        const leadCoverage = infos.filter((x) => x.lead > 0).length / Math.max(1, infos.length);
        const priorConfidence = 0.5 * popCoverage + 0.5 * leadCoverage;
        const idx = infos.map((_, i) => i), subsets = combos(idx, Math.min(k, idx.length)), plans = [];
        const pairTags = new Map();
        combos(idx, Math.min(L, k, idx.length)).forEach((pr) => {
            pairTags.set(pr.join(','), leadPairTags(pr.map((j) => ({ ...infos[j].prof, off: infos[j].off }))));
        });
        const bs = subsets.map((set) => set.reduce((x, j) => x + infos[j].score + USAGE_BRING * (infos[j].pop || 0), 0) + weatherSynergy(set.map((j) => infos[j].prof)) + USAGE_BRING * 0.5 * pairAffinity(set, infos));
        const bt = Math.max(...bs); const bw = bs.map((v) => Math.exp((v - bt) / (30 + 22 * (1 - priorConfidence)))); const bsum = bw.reduce((a, b) => a + b, 0);
        subsets.forEach((set, si) => {
            const pairs = combos(set, Math.min(L, set.length)); const ls = pairs.map((pr) => 0.5 * pr.reduce((x, j) => x + infos[j].score, 0) + USAGE_LEAD * pr.reduce((x, j) => x + (infos[j].lead || 0), 0) + pairTags.get(pr.join(',')).bonus
                + leadSynergy(pr.map((j) => infos[j].prof), set.filter((j) => !pr.includes(j)).map((j) => infos[j].prof)));
            const lt = Math.max(...ls), lw = ls.map((v) => Math.exp((v - lt) / (16 + 12 * (1 - leadCoverage)))), lsum = lw.reduce((a, b) => a + b, 0);
            pairs.forEach((pr, pi) => plans.push({ bring: set, leads: pr, w: (bw[si] / bsum) * (lw[pi] / lsum) }));
        });
        // Missing ladder priors should widen the opponent model instead of making one heuristic plan look certain.
        const uniformMix = 0.12 + 0.2 * (1 - priorConfidence);
        if (plans.length) plans.forEach((pl) => { pl.w = (1 - uniformMix) * pl.w + uniformMix / plans.length; });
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
    function fieldCombatScore(ctx, field, value) {
        const pb = ctx.pb, oldField = pb.field, oldWx = ctx.wx;
        pb.field = Object.assign({}, ctx.battle.field, { [field]: value, [field === 'weather' ? 'weatherTurns' : 'terrainTurns']: value ? 5 : 0 });
        if (field === 'weather') ctx.wx = value;
        try {
            let own = 0, theirs = 0;
            const active = ctx.battle.sides[ctx.me].active.filter((m) => m && !m.fainted);
            active.forEach((m) => ctx.foes.forEach((f) => {
                const best = Math.max(0, ...(m.moves || []).filter((mv) => isDamaging(mv.rec)).map((mv) => {
                    const c = calc(ctx, m, f.def, mv.rec, true); return c ? c.mean * accOf(ctx, mv.rec) + 0.65 * c.ko * accOf(ctx, mv.rec) : 0;
                }));
                own += best;
                const threatValue = Math.max(0, ...((threat(ctx, f, m).options || []).map((o) => o.hit * (o.frac + 0.65 * o.ko))));
                theirs += threatValue;
            }));
            active.forEach((m) => { own += (residualOutcome(pb, m, m.hp, false) - m.hp) / Math.max(1, m.maxHp); });
            ctx.foes.forEach((f) => { theirs += (residualOutcome(pb, f.def, f.def.hp, false) - f.def.hp) / Math.max(1, f.def.maxHp); });
            if (field === 'weather' && value === 'rain') {
                own += active.reduce((n, m) => n + (m.status && pb.abilityKey(m) === 'hydration' ? 0.18 * worth(ctx, m) : 0), 0);
                theirs += ctx.foes.reduce((n, f) => n + (f.real.status ? 0.18 * abilityChance(f, ['hydration']) * (f.share || 0.5) : 0), 0);
            }
            return own - theirs;
        } finally { pb.field = oldField; ctx.wx = oldWx; }
    }
    /** Value (score points) of weather w being up for my team and not theirs. */
    function weatherGain(ctx, w) {
        if (!FLAGS.weather) return 0;
        const F = ctx.battle.field;
        if (F.primal) return -35;
        const key = 'weatherUtility|' + w + '|' + (F.weather || 'none') + '|' + F.weatherTurns;
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const oldScore = fieldCombatScore(ctx, 'weather', F.weather || null) * (F.primal || F.weatherTurns > 1 ? 1 : 0.2);
        const newScore = fieldCombatScore(ctx, 'weather', w);
        const own = ctx.battle.sides[ctx.me].active.filter((m) => m && !m.fainted);
        const exposureBefore = weatherExposure(ctx, own);
        const exposureAfter = inWeather(ctx, w, () => weatherExposure(ctx, own));
        const payoff = Math.max(0, depsFor(ctx, w, null) + 0.6 * ownRoster(ctx).reduce((n, r) => n + ((r.p.deps[wxKey(w)] || 0) * (r.on ? 1 : 0.4)), 0));
        const base = 30 * depsFor(ctx, w, null) - 10 * depsFor(ctx, w, null, 'anti') - 16 * foeDeps(ctx, w) + (F.weather && F.weather !== w ? 6 : 0);
        const value = base + 54 * (newScore - oldScore) - weatherSwitchPenalty(payoff, exposureAfter, exposureAfter - exposureBefore);
        ctx.cache.set(key, value); return value;
    }
    function terrainGain(ctx, terrain) {
        const b = ctx.battle, F = b.field;
        if (F.terrain === terrain) return 0;
        const key = 'terrainUtility|' + terrain + '|' + (F.terrain || 'none') + '|' + F.terrainTurns;
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const oldScore = fieldCombatScore(ctx, 'terrain', F.terrain || null) * (F.terrainTurns > 1 ? 1 : 0.2);
        const newScore = fieldCombatScore(ctx, 'terrain', terrain);
        let support = 0;
        const expectedTurns = 3; // The current end-of-turn effect is already included in fieldCombatScore.
        const grounded = (m) => ctx.pb.isGrounded(m);
        if (terrain === 'grassy') {
            const ownHeal = b.sides[ctx.me].active.filter((m) => m && !m.fainted && grounded(m)).reduce((n, m) => n + Math.min(1 - hpFrac(m), 1 / 16) * worth(ctx, m), 0);
            const foeHeal = ctx.foes.reduce((n, f) => n + (grounded(f.def) ? Math.min(1 - hpFrac(f.real), 1 / 16) * (f.share || 0.5) : 0), 0);
            support += 100 * expectedTurns * (ownHeal - foeHeal);
        }
        if (terrain === 'electric' || terrain === 'misty') {
            const sleep = ctx.foes.reduce((n, f) => n + (hasRevealed(f, ['spore', 'sleeppowder', 'hypnosis']) ? 1 : poolHas(f.real.speciesRec, ['spore', 'sleeppowder', 'hypnosis']) ? 0.3 : 0), 0);
            const ownGrounded = b.sides[ctx.me].active.filter((m) => m && !m.fainted && grounded(m)).length;
            support += (terrain === 'electric' ? 14 : 8) * sleep * ownGrounded;
        }
        const value = 54 * (newScore - oldScore) + support;
        ctx.cache.set(key, value); return value;
    }
    function weatherSwitchPenalty(payoff, exposure, increase) {
        const lowPayoff = 1 / (1 + 3 * Math.max(0, payoff));
        return Math.min(55, 24 * Math.max(0, exposure) * lowPayoff + 36 * Math.max(0, increase));
    }
    function weatherExposure(ctx, mons) {
        return mons.reduce((sum, mon) => sum + Math.max(0, ...ctx.foes.map((f) => {
            const t = threat(ctx, f, mon);
            return Math.max(0, ...(t.options || []).map((o) => {
                const r = ctx.data.move(o.name); if (!r) return 0;
                const ty = ctx.pb.moveTypeOf(f.atk, r);
                return eff(ctx, ty, ctx.pb.typesOf(mon)) >= 2 ? Math.min(1, o.frac) : 0;
            }));
        })), 0);
    }
    /** Switching a weather setter in (as a pivot, a forced switch-in or after the weather was overridden): what the new weather is worth. */
    function setterGain(ctx, bm, outMon) {
        if (!FLAGS.weather) return 0;
        const bp = archOf(ctx, bm); if (!bp.setter || bp.setterStrength < 1) return 0;
        const b = ctx.battle, F = b.field, cur = ctx.pb.effectiveWeather(); if (bp.setter === cur) return 0; // re-setting the same weather fails: no reset
        let g = 40 * depsFor(ctx, bp.setter, outMon) - 10 * depsFor(ctx, bp.setter, outMon, 'anti') - 16 * foeDeps(ctx, bp.setter);
        if (cur) { g += 10 - 26 * depsFor(ctx, cur, outMon) + 10 * depsFor(ctx, cur, outMon, 'anti') + 8 * foeDeps(ctx, cur); if (F.weatherTurns <= 1) g *= 0.5; }
        const key = 'weatherSwitch|' + bm.uid + '|' + (outMon && outMon.uid) + '|' + bp.setter + '|' + (ctx.wx || '');
        if (!ctx.cache.has(key)) {
            const active = b.sides[ctx.me].active.filter((m) => m && !m.fainted && (!outMon || m.uid !== outMon.uid) && m.uid !== bm.uid).concat(bm);
            const before = weatherExposure(ctx, active), after = inWeather(ctx, bp.setter, () => weatherExposure(ctx, active));
            const payoff = Math.max(0, depsFor(ctx, bp.setter, outMon) + 0.6 * (bp.deps[wxKey(bp.setter)] || 0));
            ctx.cache.set(key, weatherSwitchPenalty(payoff, after, after - before));
        }
        return g - ctx.cache.get(key);
    }
    function benchAlive(ctx) { const s = ctx.battle.sides[ctx.me]; return s.bring.filter((m) => !m.fainted && !s.active.includes(m)); }
    /** Expected positioning gain after a successful pivot. Damage is scored by the move itself. */
    function pivotValue(ctx, mine, u) {
        const key = 'pivotPosition|' + u.mon.uid;
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const base = stayPosition(ctx, u);
        const mon = u.evalMon || u.mon;
        const pressure = (attacker) => ctx.foes.reduce((sum, f) => {
            const best = Math.max(0, ...(attacker.moves || []).filter((mv) => isDamaging(mv.rec)).map((mv) => {
                const c = calc(ctx, attacker, f.def, mv.rec, true); return c ? c.mean * accOf(ctx, mv.rec) + 0.65 * c.ko * accOf(ctx, mv.rec) : 0;
            }));
            return sum + best;
        }, 0) / Math.max(1, ctx.foes.length);
        const gains = benchAlive(ctx).map((bm) => switchPosition(ctx, mine, u, bm) - base +
            Math.max(-18, Math.min(18, 16 * (pressure(bm) - pressure(mon))) ) - switchMargin(ctx, u, bm) +
            sacrificeBonus(priorityRisk(ctx, mon), priorityRisk(ctx, bm), supportToPreserve(ctx, mon), worth(ctx, mon), worth(ctx, bm)));
        const value = gains.length ? Math.max(0, ...gains) * 0.8 : 0;
        const heroBonus = (norm(mon.ability || '') === 'zerotohero' && /^Palafin/.test(mon.baseRec.Name) && !mon.hero && benchAlive(ctx).length) ? 65 : 0;
        ctx.cache.set(key, value + heroBonus);
        return value + heroBonus;
    }
    function inWeather(ctx, w, fn) {
        const pb = ctx.pb, had = Object.prototype.hasOwnProperty.call(pb, 'field'), old = pb.field, oldTag = ctx.wx;
        pb.field = Object.assign({}, ctx.battle.field, { weather: w, weatherTurns: 5 }); ctx.wx = w;
        try { return fn(); } finally { if (had) pb.field = old; else delete pb.field; ctx.wx = oldTag; }
    }

    // ================================================================== knowledge from the public log
    function knowledge(battle, me) {
        let bySide = STATE.get(battle);
        if (!bySide) { bySide = new Map(); STATE.set(battle, bySide); }
        let K = bySide.get(me);
        if (!K) {
            K = {
                cursor: 0, names: new Map(), foes: new Map(), takenItems: [new Set(), new Set()],
                seenUids: new Set(), teamWeatherSetters: new Set(), turnState: null,
                opponent: { turns: 0, switches: 0, protects: 0, moves: 0 },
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
            bySide.set(me, K);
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
                        f.recentMoveCount = 0;
                        f.switches = (f.switches || 0) + 1; K.opponent.switches++;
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
                    f.moveCounts.set(norm(e.move), (f.moveCounts.get(norm(e.move)) || 0) + 1);
                    f.recentMoveCount = f.lastMove === e.move ? (f.recentMoveCount || 0) + 1 : 1;
                    f.lastMove = e.move;
                    f.lastTurn = e.turn;
                    f.actionCount = (f.actionCount || 0) + 1;
                    K.opponent.moves++;
                    if (rec && battle.moveInfo(rec).eff.protection) {
                        f.protects = (f.protects || 0) + 1; K.opponent.protects++;
                    }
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
                if (e.illusionReveal && String(e.mon).split(':')[0] === foeSideStr) {
                    const f = foeInfo(K, e.mon); f.ruledOutAbilities.clear(); f.ability = e.ability || null;
                    K.names.set(e.mon, e.name); K.pendingEntry = K.pendingEntry.filter((p) => p.uid !== e.mon);
                }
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
            f = { moves: new Set(), moveCounts: new Map(), recentMoveCount: 0, actionCount: 0, switches: 0, protects: 0, sinceSwitchMoves: new Set(), lastMove: null, lastTurn: -1, lastProtectedTurn: -1, ability: null, ruledOutAbilities: new Set(), item: null, itemConsumed: false, notChoice: false, isChoice: false, notAV: false, minEffSpe: 0, maxEffSpe: 1e9 };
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
    function abilityWeights(f) {
        if (f.real.abilitySuppressed || (f.real.volatiles && f.real.volatiles.gastroAcid)) return [];
        const abilities = possibleAbilities(f);
        if (!abilities.length) return [];
        if (f.kn.ability) return [[f.kn.ability, 1]];
        const usage = FLAGS.usage && USAGE_MODEL && USAGE_MODEL.list(f.real.speciesRec.Name, 'abilities');
        const weights = abilities.map((a) => [a, usage && usage.length ? (usage.find(([n]) => norm(n) === norm(a)) || [a, 0.01])[1] : 1]);
        const sum = weights.reduce((n, x) => n + x[1], 0) || 1;
        return weights.map(([a, w]) => [a, w / sum]);
    }
    function itemChance(ctx, f, keys) {
        if (f.kn.item && !f.kn.itemConsumed) return keys.includes(norm(f.kn.item)) ? 1 : 0;
        if (!FLAGS.usage || !USAGE_MODEL) return 0;
        return USAGE_MODEL.list(f.real.speciesRec.Name, 'items').reduce((n, [item, p]) => n + (keys.includes(norm(item)) ? p : 0), 0);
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
        const realFoes = real.active.filter((m) => m && !m.fainted).map((m) => {
            const view = battle.visibleMon(m, me), seen = foeInfo(K, m.uid).moves;
            const inferred = battle.inferIllusion(view, seen, foeSide);
            return inferred ? battle.visibleMon(m, me, inferred) : view;
        });
        ctx.foes = realFoes.map((m) => ({ real: m, def: null, atk: null, uid: m.uid, slot: m.slot, kn: foeInfo(K, m.uid) }));
        const brought = real.bring || [];
        const activeIds = new Set(realFoes.map((m) => m.uid));
        ctx.foeBench = brought.filter((m) => m && !m.fainted && !activeIds.has(m.uid)).map((m) => {
            const sp = m.speciesRec;
            return { uid: m.uid, teamIdx: m.teamIdx, speciesRec: sp, types: [sp.Type_1, sp.Type_2].filter((t) => t && t !== 'None'),
                name: sp.Name, side: foeSide };
        });
        const fake = { idx: foeSide, name: real.name, team: [], bring: Array.from({ length: fainted }, () => ({ fainted: true, slot: null })), active: [null, null], cond: real.cond, megaUsed: real.megaUsed, teraUsed: real.teraUsed };
        const pb = Object.create(battle);
        pb.sides = me === 0 ? [battle.sides[0], fake] : [fake, battle.sides[1]];
        ctx.pb = pb;
        ctx.foes.forEach((f) => { f.def = standIn(ctx, f, 'def'); f.atk = standIn(ctx, f, 'atk');
            f.atkVariants = [{ mon: f.atk, weight: 0.65 }, { mon: standIn(ctx, f, 'bulk'), weight: 0.35 }];
            fake.active[f.slot] = f.atk; });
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
        else if (variant === 'bulk') { evs = { [offKey]: 24, hp: 30, spe: 12 }; nature = NATURE_FOR[offKey]; }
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
        s.previewView = variant;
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
    function actionBefore(ctx, a, aPriority, b, bPriority) {
        if (aPriority !== bPriority) return aPriority > bPriority ? 1 : 0;
        return outspeeds(ctx, speedOf(ctx, a), speedOf(ctx, b));
    }
    function actsBefore(ctx, u, rec, foe) {
        const ownPriority = prioOf(ctx, u, rec), defender = foe.atk;
        const options = threat(ctx, foe, u).options || [];
        if (!options.length) return actionBefore(ctx, u, ownPriority, defender, 0);
        // Weight each plausible opposing priority bracket by its attack quality.
        // This preserves uncertainty when a foe has both priority and normal moves.
        const brackets = new Map();
        options.forEach((o) => {
            const weight = Math.max(0.01, o.frac || o.hit || 0);
            brackets.set(o.priority, (brackets.get(o.priority) || 0) + weight);
        });
        let value = 0, total = 0;
        brackets.forEach((weight, priority) => {
            const variants = foe.atkVariants || [{ mon: defender, weight: 1 }];
            variants.forEach((variant) => {
                const w = weight * variant.weight;
                value += w * actionBefore(ctx, u, ownPriority, variant.mon, priority);
                total += w;
            });
        });
        return total ? value / total : actionBefore(ctx, u, ownPriority, defender, 0);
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
        const attackers = team.filter((m) => m.moves.some((v) => isDamaging(v.rec)));
        const slowAttackers = attackers.filter((m) => m.stats.spe <= TR_SLOW).length;
        const tailwindUsers = team.filter((m) => m.moves.some((v) => norm(v.name) === 'tailwind')).length;
        if (attackers.length && slowAttackers >= Math.ceil(attackers.length * 0.67) && slowAttackers >= 3 && !tailwindUsers) return 'hard';
        return 'soft';
    }
    /** Share (0..1) of matchups in which my side moves first. Active Pokemon count fully, my back half as much. */
    function speedEdge(ctx, tr, myMult, foeMult) {
        const key = 'speedEdge|' + !!tr + '|' + (myMult || 1) + '|' + (foeMult || 1) + '|' + (ctx.wx || '');
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const side = ctx.battle.sides[ctx.me]; let n = 0, total = 0;
        side.bring.filter((m) => !m.fainted).forEach((m) => {
            const w = side.active.includes(m) ? 1 : 0.5; const a = speedOf(ctx, m) * (myMult || 1);
            ctx.foes.forEach((f) => {
                const b = speedOf(ctx, f.atk) * (foeMult || 1);
                let ownKO = 0, ownDamage = 0;
                (m.moves || []).filter((mv) => isDamaging(mv.rec)).forEach((mv) => {
                    const hit = calc(ctx, m, f.def, mv.rec, true); if (!hit) return;
                    const acc = accOf(ctx, mv.rec), priority = prioOf(ctx, m, mv.rec);
                    if (priority === 0) { ownKO = Math.max(ownKO, hit.ko * acc); ownDamage = Math.max(ownDamage, hit.mean * acc); }
                });
                const incoming = threat(ctx, f, m).options || [];
                const foeKO = Math.max(0, ...incoming.filter((o) => o.priority === 0).map((o) => o.ko * o.hit));
                const foeDamage = Math.max(0, ...incoming.filter((o) => o.priority === 0).map((o) => o.frac));
                const impact = 0.18 + 0.8 * (ownKO + foeKO) + 0.22 * Math.max(ownDamage, foeDamage);
                const order = a === b ? Math.max(0.25, Math.min(0.75, 0.5 + 0.12 * (ownKO - foeKO))) : (tr ? a < b : a > b) ? 1 : 0;
                n += w * impact * order; total += w * impact;
            });
        });
        const result = total ? n / total : 0.5; ctx.cache.set(key, result); return result;
    }
    function tailwindValue(ctx) {
        const trLeft = Math.min(3, ctx.battle.field.trickRoom || 0); // turns of the next three in which Trick Room would turn Tailwind against me
        const gain = (tr) => speedEdge(ctx, tr, 2) - speedEdge(ctx, tr);
        return boardValue({ ctx, speedTurns: gain(true) * trLeft + gain(false) * (3 - trLeft) });
    }
    /** Setting Trick Room, or reversing the one that is up. */
    function trickRoomValue(ctx) {
        const left = ctx.battle.field.trickRoom || 0; const d = speedEdge(ctx, !left) - speedEdge(ctx, !!left);
        if (left) return boardValue({ ctx, speedTurns: d * Math.min(3, Math.max(0, left - 1)) });
        const horizon = 4; // Trick Room runs for five turns; the setter has already spent this turn's action.
        const denial = ctx.foes.some((f) => hasRevealed(f, ['trickroom'])) && d > 0 ? 0.06 : 0;
        return boardValue({ ctx, speedTurns: horizon * d * (ctx.trMode === 'hard' && d > 0 ? 1.35 : 1),
            tempo: (ctx.trMode === 'hard' && d > 0 ? 0.08 : 0) + denial });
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
        const pMon = p.u.evalMon || p.u.mon, cMon = c.u.evalMon || c.u.mon;
        const cPrio = c.rec ? prioOf(ctx, c.u.mon, c.rec) : 0;
        const activate = actionBefore(ctx, cMon, cPrio, pMon, p.prio);
        let bonus = 0;
        if (c.speedFx && p.prio === 0 && activate > 0) {
            p.hits.forEach((h) => {
                if (!h.p) return; const fs = speedOf(ctx, h.f.atk);
                const options = threat(ctx, h.f, pMon).options || [];
                let delta = 0, weightSum = 0;
                options.forEach((o) => {
                    const variants = h.f.atkVariants || [{ mon: h.f.atk, weight: 1 }];
                    variants.forEach((v) => {
                        const w = Math.max(0.01, o.hit * (o.frac + 0.6 * o.ko)) * v.weight;
                        const enemySpeed = speedOf(ctx, v.mon), nextSpeed = fs * (c.speedFx.foe && c.speedFx.slots && c.speedFx.slots.includes(h.f.slot) ? c.speedFx.foe : 1);
                        const old = actionBefore(ctx, pMon, p.prio, v.mon, o.priority);
                        const enemyScale = c.speedFx.foe && c.speedFx.slots && c.speedFx.slots.includes(h.f.slot) ? c.speedFx.foe : 1;
                        const ownSpeed = speedOf(ctx, pMon) * (c.speedFx.mine || 1), foeSpeed = enemySpeed * enemyScale;
                        const nextTr = c.speedFx.trickRoom ? !ctx.battle.field.trickRoom : !!ctx.battle.field.trickRoom;
                        const now = p.prio !== o.priority ? (p.prio > o.priority ? 1 : 0) : ownSpeed === foeSpeed ? 0.5 : (nextTr ? ownSpeed < foeSpeed : ownSpeed > foeSpeed) ? 1 : 0;
                        delta += Math.max(0, now - old) * w; weightSum += w;
                    });
                });
                if (!weightSum) delta = Math.max(0, outspeeds(ctx, speedOf(ctx, pMon) * (c.speedFx.mine || 1), fs) - outspeeds(ctx, speedOf(ctx, pMon), fs));
                else delta /= weightSum;
                bonus += activate * h.p * delta * (8 + 35 * Math.min(1, h.ko));
            });
        }
        if (c.allyBoost && activate > 0) {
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
                        bonus += activate * (extraDmg + extraKo) * h.p * (h.f.danger || 1);
                    });
                }
            }
        }
        return bonus;
    }

    function poolHas(sp, keys) { const set = sp._poolKeys || (sp._poolKeys = new Set((sp.Moves || []).map(norm))); return keys.some((k) => set.has(k)); }

    function conditionalBasePower(ctx, att, def, rec) {
        const key = norm(rec.name), base = rec.power || 0, hp = Math.max(1, att.hp), max = Math.max(1, att.maxHp);
        const damaged = def.damagedTurn === ctx.battle.turn || (ctx.battle.log || []).some((e) => e.turn === ctx.battle.turn && e.kind === 'damage' && e.mon === def.uid && (e.amount || 0) > 0 && !/substitute took the hit/i.test(e.text || ''));
        const targetMoved = def.movedThisTurn || (ctx.battle.log || []).some((e) => e.turn === ctx.battle.turn && e.kind === 'move' && e.mon === def.uid);
        if (key === 'brine' && def.hp <= def.maxHp / 2) return base * 2;
        if (key === 'assurance' && damaged) return base * 2;
        if (key === 'payback' && targetMoved) return base * 2;
        if (['avalanche', 'revenge'].includes(key) && att.damagedTurn === ctx.battle.turn) return base * 2;
        if (['stompingtantrum', 'temperflare'].includes(key) && (att.prevMoveFailed || (att.moveHistory || []).slice(-1)[0]?.outcome === 'failed')) return base * 2;
        if ((key === 'bittermalice' || key === 'hex') && def.status) return base * 2;
        if (key === 'acrobatics' && !ctx.pb.itemKey(att)) return base * 2;
        if (key === 'knockoff') {
            const target = ctx.foes.find((f) => f.uid === def.uid);
            const likelyItem = target ? (target.real.mega ? 0 : target.kn.item && !target.kn.itemConsumed ? 1 : FLAGS.usage && USAGE_MODEL ? USAGE_MODEL.list(target.real.speciesRec.Name, 'items').reduce((sum, [name, p]) => sum + (!ctx.data.megaStones.has(norm(name)) ? p : 0), 0) : 0) : (ctx.pb.itemKey(def) && !def.mega ? 1 : 0);
            return base * (1 + 0.5 * likelyItem);
        }
        if (key === 'storedpower' || key === 'powertrip') return Math.min(860, base + 20 * Object.values(att.boosts || {}).reduce((n, v) => n + Math.max(0, v), 0));
        if (key === 'punishment') return Math.min(200, 60 + 20 * Object.values(def.boosts || {}).reduce((n, v) => n + Math.max(0, v), 0));
        if (key === 'eruption' || key === 'waterspout') return Math.max(1, Math.floor(150 * hp / max));
        if (key === 'flail' || key === 'reversal') {
            const band = Math.floor(48 * hp / max);
            return band <= 1 ? 200 : band <= 4 ? 150 : band <= 9 ? 100 : band <= 16 ? 80 : band <= 32 ? 40 : 20;
        }
        if (key === 'electroball' || key === 'gyroball') {
            const userSpeed = Math.max(1, speedOf(ctx, att)), targetSpeed = Math.max(1, speedOf(ctx, def)), ratio = targetSpeed / userSpeed;
            if (key === 'gyroball') return Math.min(150, Math.floor(25 * ratio) + 1);
            const faster = userSpeed / targetSpeed;
            return faster >= 4 ? 150 : faster >= 3 ? 120 : faster >= 2 ? 80 : faster >= 1 ? 60 : 40;
        }
        if (key === 'crushgrip' || key === 'wringout') return Math.max(1, Math.floor(120 * def.hp / Math.max(1, def.maxHp)));
        if (key === 'smellingsalts') return def.status === 'par' ? 140 : 70;
        if (key === 'wakeupslap') return def.status === 'slp' || ctx.pb.abilityKey(def) === 'comatose' ? 140 : 70;
        if (key === 'magnitude') return 70;
        if (key === 'echoedvoice') { const echo = ctx.pb.field.echo; return 40 * (echo && echo.turn === ctx.battle.turn ? Math.min(5, echo.n + 1) : 1); }
        if (key === 'retaliate') return ctx.pb.sides[att.side].lastFaintTurn === ctx.battle.turn - 1 ? 140 : 70;
        if (key === 'furycutter' || key === 'rollout' || key === 'iceball') {
            const chain = att.volatiles && att.volatiles.chain, prior = chain && chain.key === key && chain.turn === ctx.battle.turn - 1 ? chain.n : 0;
            const curled = att.usedMoves && [...att.usedMoves].some((move) => norm(move) === 'defensecurl');
            const initial = ['rollout', 'iceball'].includes(key) ? curled ? 60 : 30 : 40;
            return Math.min(160, initial * Math.pow(2, prior));
        }
        return null;
    }

    function calc(ctx, att, def, rec, solo) {
        const fingerprint = (m) => [m.hp, m.maxHp, m.item, m.status, m.ability, m.types && m.types.join(','), m.terastallized ? m.teraType : '',
            m.stats && [m.stats.atk, m.stats.def, m.stats.spa, m.stats.spd, m.stats.spe].join(','),
            m.boosts && ['atk', 'def', 'spa', 'spd', 'spe'].map((k) => m.boosts[k] || 0).join(','), m.volatiles && !!m.volatiles.helpingHand,
            m.damagedTurn, m.movedThisTurn, m.prevMoveFailed, m.moveHistory && m.moveHistory.slice(-1)[0] && m.moveHistory.slice(-1)[0].outcome].join(':');
        const key = att.uid + '|' + def.uid + '|' + rec.name + '|' + (solo ? 1 : 0) + '|' + fingerprint(att) + '|' + fingerprint(def) + '|' + (def.slot == null ? 'b' : 'a') + '|' + (ctx.wx || '') + '|' + (ctx.pb.field.terrain || '') + '|' + (att.mega ? 'm' : '') + '|' + (att.previewView || '') + '|' + (def.previewView || '');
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
                // Opposing Beat Up users have an unknown bench. Estimate the
                // remaining hits without reading their private party sets.
                const party = att.side === ctx.me
                    ? ctx.battle.sides[att.side].bring.filter((m) => m === att || (!m.fainted && !m.status))
                    : [att, { baseRec: { Attack: 75 } }, { baseRec: { Attack: 75 } }, { baseRec: { Attack: 75 } }];
                const n = Math.max(1, party.length);
                const avgBp = party.reduce((s, m) => s + 5 + Math.floor(((m.baseRec && m.baseRec.Attack) || 50) / 10), 0) / n;
                const r = ctx.pb.bridge.damage(ctx.pb, att, def, rec, { crit: false, soloTarget: true, basePower: Math.round(avgBp) });
                if (r && r.rolls && r.rolls.length && Math.max(...r.rolls) > 0) {
                    const rolls = r.rolls.map((x) => x * n); const hp = Math.max(1, def.hp);
                    const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
                    out = { mean: mean / hp, min: Math.min(...rolls) / hp, max: Math.max(...rolls) / hp, ko: rolls.filter((x) => x >= hp).length / rolls.length, rolls: rolls.map((x) => x / hp), hits: n };
                }
            } else {
                const opts = { crit: false, soloTarget: !!solo };
                const conditionalPower = conditionalBasePower(ctx, att, def, rec);
                if (conditionalPower != null) opts.basePower = conditionalPower;
                const r = ctx.pb.bridge.damage(ctx.pb, att, def, rec, opts);
                if (r && r.rolls && r.rolls.length && Math.max(...r.rolls) > 0) {
                    const rolls = r.rolls; const hp = Math.max(1, def.hp);
                    const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
                    out = { mean: mean / hp, min: Math.min(...rolls) / hp, max: Math.max(...rolls) / hp, ko: rolls.filter((x) => x >= hp).length / rolls.length, rolls: rolls.map((x) => x / hp) };
                }
            }
        } catch (e) { out = null; }
        ctx.cache.set(key, out); return out;
    }
    /** Chance that a foe's unrevealed (or revealed) ability is the given one: 1 / 0 once revealed or narrowed down. */
    function abilityChance(f, keys, user) {
        if (user && MOLD_BREAKER_ABILITIES.has(norm(user.ability || ''))) return 0;
        return abilityWeights(f).reduce((sum, [a, p]) => sum + (keys.includes(norm(a)) ? p : 0), 0);
    }
    /** Chance an unrevealed ability of this foe species makes the move useless (Levitate vs Ground, Flash Fire vs Fire...). */
    function abilityImmunity(f, type, user) {
        const bad = IMMUNITY_ABILITIES[type]; if (!bad) return 0;
        return abilityChance(f, bad, user);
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
        const none = ctx.foes.reduce((p, g) => p * (1 - abilityChance(g, PRIORITY_BLOCK_ABILITIES, user)), 1);
        return 1 - none;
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
        return abilityWeights(f).reduce((x, [a, p]) => { const k = norm(a); return x + (abList.includes(k) ? (ABSORB_VALUE[k] || 15) * p : 0); }, 0);
    }
    function pProtect(ctx, f, choices) {
        const adjust = (base) => {
            if (!choices) return base;
            const pressure = choices.reduce((n, c) => {
                if (!c || c.tag !== 'attack') return n;
                const h = (c.hits || []).find((x) => x.f === f);
                return n + (h ? Math.max(h.ko, h.mean * h.p) : 0);
            }, 0);
            const setup = choices.some((c) => c && ['setup', 'speed', 'screen', 'field'].includes(c.tag));
            const empirical = f.kn.actionCount ? f.kn.protects / f.kn.actionCount : 0;
            return Math.max(0, Math.min(0.85, base + Math.min(0.24, pressure * 0.16) - (pressure < 0.05 && setup ? 0.07 : 0) + 0.12 * empirical));
        };
        const k = f.kn; const prot = (n) => { const r = ctx.data.move(n); return !!r && !!info(ctx, r).eff.protection; };
        if (choiceLockedMove(f) && !prot(choiceLockedMove(f))) return adjust(0);
        if (itemChance(ctx, f, ['assaultvest']) >= 0.85) return adjust(0);
        if (f.real.volatiles && f.real.volatiles.taunt) return adjust(0);
        if (f.real.volatiles && f.real.volatiles.encore && !prot(f.real.volatiles.encore.move)) return adjust(0);
        if ((k.lastMove && prot(k.lastMove)) || k.lastProtectedTurn === ctx.battle.turn - 1 || f.real.protectCount > 0) return adjust(0.03);
        if ([...k.moves].some(prot)) return adjust(0.42 + 0.15 * (1 - hpFrac(f.real)));
        if (k.moves.size >= 4) return adjust(0);
        const usage = FLAGS.usage && USAGE_MODEL ? USAGE_MODEL.list(f.real.speciesRec.Name, 'moves') : [];
        const usageProtect = usage.reduce((sum, [name, p]) => sum + (prot(name) ? p : 0), 0);
        const base = Math.max(poolHas(f.real.speciesRec, ['protect', 'detect', 'kingsshield', 'spikyshield', 'banefulbunker']) ? 0.14 : 0, usageProtect * 0.6);
        return adjust(base ? Math.min(0.35, base + 0.1 * (1 - hpFrac(f.real))) : 0);
    }
    const hasRevealed = (f, keys) => [...f.kn.moves].some((m) => keys.includes(norm(m)));

    const PREDICTED_SUPPORT = ['taunt', 'encore', 'haze', 'clearsmog', 'roar', 'whirlwind', 'dragontail', 'circlethrow', 'spore', 'sleeppowder', 'hypnosis', 'thunderwave', 'willowisp', 'tailwind', 'trickroom', 'followme', 'ragepowder'];
    function supportMoveChance(ctx, f, key) {
        const move = ctx.data.move(key);
        if (move && [...f.kn.moves].some((name) => norm(name) === key)) return 0.72;
        if (!poolHas(f.real.speciesRec, [key]) || f.kn.moves.size >= 4) return 0;
        if (FLAGS.usage && USAGE_MODEL) {
            const row = USAGE_MODEL.list(f.real.speciesRec.Name, 'moves').find(([n]) => norm(n) === key);
            if (row) return Math.min(0.28, row[1] * 0.3);
        }
        return 0.055;
    }
    function opponentSupportPlan(ctx, f, choices) {
        let actionChance = 0, score = 0;
        for (const key of PREDICTED_SUPPORT) {
            const p = supportMoveChance(ctx, f, key); if (!p) continue;
            let value = 0;
            if (key === 'taunt') {
                value = Math.max(0, ...choices.map((c) => c && !['protect', 'switch'].includes(c.tag) && (['setup', 'speed', 'screen', 'field', 'support', 'redirect'].includes(c.tag) ? 32 :
                    c.rec && c.rec.damage_class === 'Status' ? 18 : 0)));
            } else if (key === 'encore' && f.kn.lastMove) {
                const prev = ctx.data.move(f.kn.lastMove);
                value = prev && (info(ctx, prev).eff.protection || prev.damage_class === 'Status') ? 30 : 8;
                if (choices.some((c) => c && c.rec && norm(c.rec.name) === norm(f.kn.lastMove))) value *= 0.15;
                if (choices.every((c) => !c || ['protect', 'switch'].includes(c.tag))) value = 0;
            } else if (key === 'haze' || key === 'clearsmog') {
                const boosts = choices.reduce((n, c) => n + (c && c.u ? Object.values((c.u.evalMon || c.u.mon).boosts || {}).reduce((s, v) => s + Math.max(0, v), 0) : 0), 0);
                value = choices.some((c) => c && c.tag === 'setup') ? 28 + 5 * Math.min(3, boosts) : 0;
            } else if (['roar', 'whirlwind', 'dragontail', 'circlethrow'].includes(key)) {
                value = choices.reduce((n, c) => n + (c && c.tag === 'setup' && c.u ? 22 * worth(ctx, c.u.evalMon || c.u.mon) : 0), 0);
            } else if (['spore', 'sleeppowder', 'hypnosis'].includes(key)) {
                value = Math.max(0, ...choices.map((c) => {
                    if (!c || !c.u || c.tag === 'protect' || c.kind === 'switch') return 0;
                    const mon = c.u.evalMon || c.u.mon, types = ctx.pb.typesOf(mon);
                    const ab = norm(mon.ability || '');
                    const allySweetVeil = ctx.battle.sides[ctx.me].active.some((ally) => ally && !ally.fainted && norm(ally.ability || '') === 'sweetveil');
                    if (mon.status || types.includes('Grass') || ['insomnia', 'vitalspirit', 'sweetveil', 'overcoat'].includes(ab) || allySweetVeil || norm(mon.item || '') === 'safetygoggles') return 0;
                    return 38;
                }));
            } else if (key === 'thunderwave' || key === 'willowisp') {
                value = choices.some((c) => c && c.tag === 'attack' && (c.prio || 0) === 0) ? 13 : 5;
            } else if (key === 'tailwind' || key === 'trickroom') {
                const edge = speedEdge(ctx, key === 'trickroom', 1, 1);
                value = Math.max(0, (key === 'trickroom' ? 0.5 - edge : edge - 0.5) * 35);
            } else if (key === 'followme' || key === 'ragepowder') {
                value = choices.reduce((n, c) => n + (c && c.tag === 'attack' && !c.spread ? 12 : 0), 0);
            }
            if (value > 0) { actionChance += p; score = Math.max(score, p * value); }
        }
        return { probability: Math.min(0.35, actionChance), score };
    }
    function benchStandIn(ctx, profile) {
        const key = 'bench|' + profile.uid;
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const sp = profile.speciesRec, real = { uid: profile.uid, side: ctx.foeSide, teamIdx: profile.teamIdx, slot: null, name: profile.name,
            speciesRec: sp, baseRec: sp, level: 50, hp: 100, maxHp: 100, types: profile.types.slice(), status: null, boosts: {}, volatiles: {}, teraType: null };
        const wrapper = { real, uid: profile.uid, slot: null, kn: foeInfo(ctx.K, profile.uid) };
        const mon = standIn(ctx, wrapper, 'def'); mon.uid = profile.uid + '|bench'; mon.slot = null;
        ctx.cache.set(key, mon); return mon;
    }
    function opponentSwitchPlan(ctx, f, mine, choices) {
        if (!ctx.foeBench || !ctx.foeBench.length || (f.real.volatiles && ['trapped', 'partialTrap', 'ingrain', 'commanding', 'commanded'].some((k) => f.real.volatiles[k]))) return { probability: 0, into: null };
        const actions = choices ? choices.filter((c) => c && c.tag === 'attack' && c.rec && c.hits.some((h) => h.f === f)).map((c) => ({ mon: c.u.evalMon || c.u.mon, rec: c.rec })) :
            mine.flatMap((u) => (u.mon.moves || []).filter((m) => isDamaging(m.rec)).map((m) => ({ mon: u.evalMon || u.mon, rec: m.rec })));
        if (!actions.length) return { probability: 0, into: null };
        const current = Math.max(0, ...actions.map(({ mon, rec }) => { const c = calc(ctx, mon, f.def, rec, true); return c ? c.mean * accOf(ctx, rec) : 0; }));
        const candidates = ctx.foeBench.map((p) => {
            const def = benchStandIn(ctx, p);
            const incoming = Math.max(0, ...actions.map(({ mon, rec }) => { const c = calc(ctx, mon, def, rec, true); return c ? c.mean * accOf(ctx, rec) : 0; }));
            return { profile: p, def, incoming };
        }).sort((a, b) => a.incoming - b.incoming);
        const best = candidates[0];
        const threat = Math.max(0, ...actions.map(({ mon, rec }) => { const c = calc(ctx, mon, f.def, rec, true); return c ? c.ko : 0; }));
        const safer = best && current - best.incoming;
        if (!best || safer < 0.2 || current < 0.25) return { probability: 0, into: null };
        const history = f.kn.switches / Math.max(1, f.kn.switches + f.kn.actionCount);
        return { probability: Math.min(0.42, 0.04 + 0.2 * threat + 0.18 * Math.min(1, safer) + 0.12 * history), into: best };
    }

    /** Best predicted attack of foe f against my Pokemon d: { frac, ko, spreadFrac, prioFrac, prioKo } (fractions of d's current HP). */
    function threat(ctx, f, d) {
        const key = 'thr|' + f.uid + '|' + d.uid + '|' + d.hp + '|' + (ctx.wx || '') + '|' + (ctx.pb.field.terrain || '') + '|' + (d.terastallized ? d.teraType : '') + '|' + f.kn.moves.size + '|' + (f.viewKey || '');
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
            const suspectedChoice = !f.kn.notChoice && f.kn.recentMoveCount >= 2 ? Math.min(0.65, 0.3 + 0.08 * f.kn.recentMoveCount) : 0;
            [...f.kn.moves].forEach((n) => { const r = ctx.data.move(n); if (r && isDamaging(r)) recs.push({ r, w: norm(n) === norm(f.kn.lastMove) ? 1 : 1 - suspectedChoice }); });
            if (f.kn.moves.size < 4) {
                const sp = f.real.speciesRec; const cat = sp.Attack >= sp['Sp.Atk'] ? 'Physical' : 'Special';
                const other = cat === 'Physical' ? 'Special' : 'Physical'; const close = Math.min(sp.Attack, sp['Sp.Atk']) >= 0.85 * Math.max(sp.Attack, sp['Sp.Atk']);
                ctx.battle.typesOf(f.real).forEach((t) => {
                    [cat].concat(close ? [other] : []).forEach((c) => { const g = genericAttack(ctx.data, t, c); if (g) recs.push({ r: g, w: 0.6 * (1 - suspectedChoice) }); });
                });
                // The visible species move pool is public. Add a few plausible
                // non-STAB coverage options so common matchup attacks are not
                // invisible before the opponent reveals its set.
                const seen = new Set(recs.map((x) => norm(x.r.name)));
                const defTypes = ctx.pb.typesOf(d), stabs = new Set(ctx.battle.typesOf(f.real));
                const coverage = (sp.Moves || []).map((name) => ctx.data.move(name)).filter((r) => {
                    if (!r || seen.has(norm(r.name)) || !r.power || r.power < 55 || !['Physical', 'Special'].includes(r.damage_class)) return false;
                    if (ctx.BC.MoveIndex.isSpread(r.name)) return false;
                    const type = ctx.pb.moveTypeOf(f.atk, r);
                    return !stabs.has(type) && eff(ctx, type, defTypes) > 1;
                }).map((r) => {
                    const type = ctx.pb.moveTypeOf(f.atk, r), typeMod = eff(ctx, type, defTypes);
                    const offense = r.damage_class === 'Physical' ? sp.Attack : sp['Sp.Atk'];
                    return { r, score: 100 * typeMod + Math.min(100, r.power || 0) + Math.min(30, offense / 5) + (r.accuracy == null || r.accuracy >= 100 ? 8 : r.accuracy / 12) };
                }).sort((a, b) => b.score - a.score);
                const coverageTypes = new Set();
                coverage.slice(0, 12).forEach(({ r }) => {
                    const type = ctx.pb.moveTypeOf(f.atk, r);
                    if (coverageTypes.has(type) || recs.filter((x) => x.w === 0.2).length >= 4) return;
                    coverageTypes.add(type); recs.push({ r, w: 0.2 * (1 - suspectedChoice) });
                });
            }
        }
        let best = { frac: 0, ko: 0, spreadFrac: 0, prioFrac: 0, prioKo: 0, options: [] };
        const dPrioBlocked = (ctx.pb.field.terrain === 'psychic' && ctx.pb.isGrounded(d)) ||
            ctx.battle.sides[ctx.me].active.some((m) => m && !m.fainted && PRIORITY_BLOCK_ABILITIES.includes(norm(m.ability || '')));
        recs.forEach(({ r, w }) => {
            const inf = info(ctx, r);
            if (inf.hand.noop) return;
            const effTarget = ctx.pb.targetTypeFor(f.atk, inf);
            const isSpread = effTarget === 'allAdjacentFoes' || effTarget === 'allAdjacent';
            const pri = prioOf(ctx, f.atk, r);
            if (pri > 0 && dPrioBlocked && !MOLD_BREAKER_ABILITIES.has(norm(f.atk.ability || ''))) return;
            const variants = f.atkVariants || [{ mon: f.atk, weight: 1 }];
            const samples = variants.map((v) => ({ ...v, c: calc(ctx, v.mon, d, r, false) })).filter((v) => v.c);
            if (!samples.length) return;
            const c = {
                mean: samples.reduce((s, v) => s + v.weight * v.c.mean, 0),
                min: Math.min(...samples.map((v) => v.c.min)), max: Math.max(...samples.map((v) => v.c.max)),
                ko: samples.reduce((s, v) => s + v.weight * v.c.ko, 0),
                rolls: samples.flatMap((v) => Array.from({ length: Math.max(1, Math.round(v.weight * 20)) }, () => v.c.rolls || []).flat())
            };
            const imm = variants.reduce((sum, v) => sum + v.weight * (1 - abilityImmunity(f, ctx.pb.moveTypeOf(v.mon, r), v.mon)), 0);
            const v = c.mean * accOf(ctx, r) * w * imm;
            const ko = c.ko * accOf(ctx, r) * w * imm;
            best.options.push({ ...c, name: r.name, physical: r.damage_class === 'Physical', hit: accOf(ctx, r) * w * imm, frac: v, ko, priority: pri, spread: isSpread });
            if (v + 0.65 * ko > best.frac + 0.65 * best.ko) { best.frac = v; best.ko = ko; }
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
        const usageChance = itemChance(ctx, f, ['focussash']); if (usageChance > 0) return usageChance;
        const sp = f.real.speciesRec;
        const bulk = sp.HP * (sp.Defense + sp['Sp.Def']) / 2;
        return bulk <= 12500 ? 0.35 : 0.1;
    }

    // Discrete damage distributions in fractions of current HP. The final
    // bucket contains all lethal outcomes. Accuracy is a separate outcome.
    const HP_BINS = 32;
    const DAMAGE_CACHE = new WeakMap();
    function emptyDamage() { const d = Array(HP_BINS + 1).fill(0); d[0] = 1; return d; }
    function damageDistribution(h, chance) {
        const p = Math.max(0, Math.min(1, chance == null ? 1 : chance));
        let cache = DAMAGE_CACHE.get(h);
        if (cache && cache.has(p)) return cache.get(p);
        if (!cache) { cache = new Map(); DAMAGE_CACHE.set(h, cache); }
        const out = Array(HP_BINS + 1).fill(0);
        const rolls = h.rolls || Array.from({ length: 16 }, (_, i) => (h.min || 0) + ((h.max || 0) - (h.min || 0)) * i / 15);
        out[0] = 1 - p;
        rolls.forEach((v) => {
            const bin = v >= 1 ? HP_BINS : Math.max(0, Math.min(HP_BINS - 1, Math.round(v * HP_BINS)));
            out[bin] += p / rolls.length;
        });
        cache.set(p, out); return out;
    }
    function addDamage(a, b) {
        const out = Array(HP_BINS + 1).fill(0);
        a.forEach((p, i) => { if (p) b.forEach((q, j) => { if (q) out[Math.min(HP_BINS, i + j)] += p * q; }); });
        return out;
    }
    function damageSummary(d) {
        return { inc: d.reduce((s, p, i) => s + p * i / HP_BINS, 0), ko: d[HP_BINS] };
    }
    function beforeAction(ctx, f, mon, priority, ownPriority) {
        if (priority !== ownPriority) return priority > ownPriority ? 1 : 0;
        const key = 'order|' + f.uid + '|' + mon.uid + '|' + priority + '|' + ownPriority + '|' + !!mon.mega + '|' + (ctx.wx || '');
        if (ctx.cache && ctx.cache.has(key)) return ctx.cache.get(key);
        const variants = f.atkVariants || [{ mon: f.atk, weight: 1 }];
        const order = variants.reduce((sum, v) => sum + v.weight * actionBefore(ctx, v.mon, priority, mon, ownPriority), 0);
        if (ctx.cache) ctx.cache.set(key, order);
        return order;
    }
    function illusionTarget(ctx, mon) {
        if (!mon.illusion) return mon;
        const key = 'illusionTarget|' + mon.uid;
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const sp = ctx.data.species(mon.illusion.species); if (!sp) return mon;
        const ab = Array.isArray(sp.Ability) ? sp.Ability[0] : sp.Ability;
        const fake = ctx.battle._makeMon({ species: sp.Name, ability: ab || '', level: mon.level, nature: 'Hardy', moves: [] }, mon.side, mon.teamIdx);
        fake.uid = mon.uid + '|appearance'; fake.slot = mon.slot; fake.status = mon.status;
        fake.hp = Math.max(1, Math.round(fake.maxHp * hpFrac(mon))); fake.boosts = { ...mon.boosts };
        ctx.cache.set(key, fake); return fake;
    }
    function incomingPlan(ctx, f, mons, mine, choices) {
        const key = 'incomingPlan|' + f.uid + '|' + (ctx.wx || '') + '|' + mons.map((m) => [m.uid, !!m.mega, m.hp, !!m.terastallized, m.teraType].join(':')).join('|');
        if (ctx.cache && ctx.cache.has(key)) return ctx.cache.get(key);
        const actual = mons.map((m, i) => (choices && choices[i] && choices[i].kind === 'switch'
            ? threat(ctx, f, m) : mine[i].thr && mine[i].thr[f.uid] || threat(ctx, f, m)).options || []);
        const perceived = mons.map((m, i) => illusionTarget(ctx, m) === m ? actual[i] : (threat(ctx, f, illusionTarget(ctx, m)).options || []));
        const opts = actual.map((list, i) => list.concat(perceived[i].filter((o) => !list.some((v) => v.name === o.name))
            .map((o) => ({ ...o, frac: 0, ko: 0, min: 0, max: 0, rolls: [0] }))));
        const quality = (o, i) => {
            const v = perceived[i].find((x) => x.name === o.name) || (illusionTarget(ctx, mons[i]) === mons[i] ? o : { frac: 0, ko: 0 });
            const partnerThreat = ctx.foes.filter((g) => g !== f).reduce((best, g) => {
                const t = threat(ctx, g, mons[i]); return Math.max(best, t.frac + 0.85 * t.ko);
            }, 0);
            const coordinated = 0.12 * Math.min(1, partnerThreat) * Math.min(1, v.frac + 0.85 * v.ko);
            return Math.min(1, v.frac) + 0.85 * v.ko * (0.7 + 0.3 * beforeAction(ctx, f, illusionTarget(ctx, mons[i]), o.priority, 0)) + coordinated;
        };
        const single = opts.map((list, i) => list.filter((o) => !o.spread)
            .reduce((best, o) => !best || quality(o, i) > quality(best, i) ? o : best, null));
        const spreadNames = [...new Set(opts.flatMap((list) => list.filter((o) => o.spread).map((o) => o.name)))];
        const spread = spreadNames.map((name) => opts.map((list) => list.find((o) => o.spread && o.name === name) || null))
            .reduce((best, list) => {
                const q = list.reduce((n, o, i) => n + (o ? quality(o, i) : 0), 0);
                return !best || q > best.q ? { list, q } : best;
            }, null);
        const weights = single.map((o, i) => o ? Math.pow(0.04 + quality(o, i), 2) : 0);
        const singleWeight = Math.max(0, ...weights), spreadWeight = spread ? Math.pow(0.04 + spread.q, 2) : 0;
        const pSpread = spreadWeight / Math.max(1e-9, singleWeight + spreadWeight);
        const sum = weights.reduce((a, b) => a + b, 0) || 1, aim = weights.map((w) => w / sum);
        const plan = { opts, single, spread, pSpread, aim };
        if (ctx.cache) ctx.cache.set(key, plan);
        return plan;
    }
    /** Each foe chooses one move. Spread moves hit both slots, while single
     * targets are mutually exclusive. Independent foe distributions combine
     * into the chance of a double-up KO before our chosen action. */
    function forecastIncoming(ctx, mine, choices, ownPriority, joint = true) {
        const mons = mine.map((u, i) => choices && choices[i] && choices[i].kind === 'switch' && choices[i].bm
            ? choices[i].bm : (u.evalMon || u.mon));
        const dist = mons.map(emptyDamage);
        const redirect = choices && joint ? choices.findIndex((c) => c && c.tag === 'redirect') : -1;
        const wideChoice = choices && joint && choices.find((c) => c && c.tag === 'wideguard');
        const quickChoice = choices && joint && choices.find((c) => c && c.tag === 'quickguard');
        const wide = !!wideChoice, quick = !!quickChoice;
        const intimidate = choices ? choices.filter((c) => c && c.kind === 'switch' && c.bm &&
            ctx.battle.abilityKey(c.bm) === 'intimidate').length : 0;
        ctx.foes.forEach((f) => {
            const { opts, single, spread, pSpread, aim } = incomingPlan(ctx, f, mons, mine, choices);
            const supportPlan = choices && joint ? opponentSupportPlan(ctx, f, choices) : { probability: 0 };
            const switchPlan = choices && joint ? opponentSwitchPlan(ctx, f, mine, choices) : { probability: 0 };
            const nonAttack = Math.min(0.55, supportPlan.probability + switchPlan.probability);
            const redirP = redirect < 0 ? 0 : Math.max(0, Math.min(1, choices[redirect].effRedir == null ? 1 : choices[redirect].effRedir));
            let deny = 0;
            if (choices && joint) choices.forEach((c) => {
                if (!c || c.tag !== 'attack' || !c.rec) return;
                const h = c.hits.find((x) => x.f === f); if (!h) return;
                const flinch = norm(c.rec.name) === 'fakeout' ? 1 - flinchBlockProb(ctx, c.u.evalMon || c.u.mon, f) : 0;
                const p = Math.min(1, h.p * actsBefore(ctx, c.u.evalMon || c.u.mon, c.rec, f) * Math.max(h.ko, flinch));
                deny = 1 - (1 - deny) * (1 - p);
            });
            mons.forEach((m, i) => {
                const mix = Array(HP_BINS + 1).fill(0); let used = 0;
                const add = (o, weight, isSpread) => {
                    if (!o || !(weight > 0)) return;
                    const ownProtection = choices && choices[i] && choices[i].tag === 'protect'
                        ? Math.max(0, Math.min(1, choices[i].protectChance == null ? 1 : choices[i].protectChance)) : 0;
                    const guardProtection = (wide && isSpread ? wideChoice.protectChance == null ? 1 : wideChoice.protectChance : 0) ||
                        (quick && o.priority > 0 ? quickChoice.protectChance == null ? 1 : quickChoice.protectChance : 0);
                    const protection = 1 - (1 - ownProtection) * (1 - guardProtection);
                    const ownPrio = Array.isArray(ownPriority) ? ownPriority[i] : ownPriority;
                    const before = ownPrio == null ? 1 : beforeAction(ctx, f, m, o.priority, ownPrio);
                    const p = weight * before * (1 - deny) * (1 - nonAttack) * (1 - protection);
                    let hit = o;
                    if (intimidate && !(f.real.volatiles && f.real.volatiles.substitute)) {
                        const abilities = abilityWeights(f), phys = o.physical ? 1 : 0;
                        const change = abilities.reduce((s, [ab, p]) => s + p * dropOutcome(dropReactionOf(ctx.data, ab), phys, { atk: -1 }), 0);
                        const mult = Math.max(0.5, Math.min(2, 1 + intimidate * change));
                        hit = { min: o.min * mult, max: o.max * mult, rolls: o.rolls && o.rolls.map((v) => v * mult) };
                    }
                    const d = damageDistribution(hit, o.hit);
                    d.forEach((v, j) => { mix[j] += p * v; }); used += p;
                };
                if (spread) add(spread.list[i], pSpread, true);
                single.forEach((o, target) => {
                    const w = (1 - pSpread) * aim[target];
                    if (target === i) add(o, w * (1 - redirP), false);
                    if (i === redirect && o) {
                        const redirected = opts[i].find((v) => !v.spread && v.name === o.name);
                        add(redirected, w * redirP, false);
                    }
                });
                mix[0] += Math.max(0, 1 - used);
                dist[i] = addDamage(dist[i], mix);
            });
        });
        return dist.map(damageSummary);
    }
    function forecastReplacement(ctx, mine, replaced, mon) {
        const lineup = mine.map((u) => u === replaced ? {
            mon, thr: Object.fromEntries(ctx.foes.map((f) => [f.uid, threat(ctx, f, mon)]))
        } : u);
        return forecastIncoming(ctx, lineup, null, null)[mine.indexOf(replaced)];
    }
    function analyseMine(ctx, mine) {
        mine.forEach((u) => { u.thr = {}; });
        const forecasts = new Map();
        const forecast = (priority) => {
            const key = priority == null ? 'all' : priority;
            if (!forecasts.has(key)) forecasts.set(key, forecastIncoming(ctx, mine, null, priority));
            return forecasts.get(key);
        };
        mine.forEach((u) => ctx.foes.forEach((f) => { u.thr[f.uid] = threat(ctx, f, u.evalMon || u.mon); }));
        const normal = forecast(0), all = forecast(null), fast = forecast(1);
        const myPrioBlock = ctx.pb.field.terrain === 'psychic' ? 'terrain' :
            mine.some((w) => PRIORITY_BLOCK_ABILITIES.includes(norm((w.evalMon || w.mon).ability || ''))) ? 'ability' : null;
        mine.forEach((u, i) => {
            u.inc = all[i].inc; u.spreadInc = 0; u.prioInc = 0;
            const mon = u.evalMon || u.mon;
            ctx.foes.forEach((f) => {
                const t = u.thr[f.uid];
                u.spreadInc += t.spreadFrac || 0;
                u.prioInc += t.prioFrac || 0;
            });
            u.pKill = normal[i].ko; u.pKillAll = all[i].ko; u.pKillPrio = fast[i].ko;
            u.killAt = (priority) => forecast(priority)[i].ko;
            u.priorityFor = (rec) => prioOf(ctx, mon, rec);
            const fakeImmune = (ctx.battle.typesOf(mon).includes('Ghost') && !ctx.foes.some((f) => abilityChance(f, ['scrappy', 'mindseye']) > 0)) ||
                ['innerfocus', 'shielddust'].includes(norm(mon.ability || '')) ||
                norm(mon.item || '') === 'covertcloak' ||
                (mon.volatiles && mon.volatiles.substitute) ||
                myPrioBlock === 'ability' || (myPrioBlock === 'terrain' && ctx.pb.isGrounded(mon));
            u.pFake = fakeImmune ? 0 : ctx.foes.reduce((s, f) => s + (f.real.moveActions === 0 && !choiceLockedMove(f) && (hasRevealed(f, ['fakeout']) || (f.kn.moves.size < 4 && !f.kn.moves.size && poolHas(f.real.speciesRec, ['fakeout']))) ? 0.35 : 0), 0);
        });
    }
    const surv = (u, rec) => {
        const pr = rec ? (u.priorityFor ? u.priorityFor(rec) : priorityOf(rec)) : 0;
        const pk = u.killAt ? u.killAt(pr) : pr > 0 ? u.pKillPrio : pr < 0 ? u.pKillAll : u.pKill;
        return (1 - pk) * (1 - Math.min(0.6, u.pFake));
    };

    function foeShare(ctx, mine) {
        const tot = ctx.foes.map((f) => mine.reduce((s, u) => s + u.thr[f.uid].frac, 0)); const sum = tot.reduce((a, b) => a + b, 0) || 1;
        ctx.foes.forEach((f, i) => { f.share = tot[i] / sum; f.threatTotal = tot[i]; });
    }

    /** How much a Pokemon is still worth: the damage it can do to the foes now on the field (0.5 .. 1.5). */
    function worth(ctx, mon) {
        const cacheKey = 'strategicWorth|' + mon.uid + '|' + mon.hp + '|' + !!mon.mega + '|' + (mon.terastallized ? mon.teraType : '');
        if (ctx.cache.has(cacheKey)) return ctx.cache.get(cacheKey);
        let sum = 0;
        ctx.foes.forEach((f) => { let off = 0; mon.moves.forEach((mv) => { if (!isDamaging(mv.rec) || info(ctx, mv.rec).hand.noop) return; const c = calc(ctx, mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec)); }); sum += Math.min(1, off); });
        const team = ctx.battle.sides[ctx.me].bring.filter((m) => !m.fainted), arch = archOf(ctx, mon);
        let uniqueRole = 0;
        [['tw', 0.11], ['tr', 0.1], ['redirect', 0.1], ['fo', 0.06]].forEach(([role, value]) => {
            if (arch[role] && team.filter((m) => archOf(ctx, m)[role]).length === 1) uniqueRole += value;
        });
        const value = 0.5 + sum / Math.max(1, ctx.foes.length) + 0.55 * arch.util + uniqueRole;
        ctx.cache.set(cacheKey, value);
        return value; // Preserve unique speed, redirection, and disruption tools for endgames.
    }
    /** A foe that can remove many of my remaining Pokemon (or has boosted) is a cleaner and should be dealt with first. */
    function dangerOf(ctx) {
        const alive = ctx.battle.sides[ctx.me].team.filter((m) => !m.fainted && ctx.battle.sides[ctx.me].bring.includes(m));
        ctx.foes.forEach((f) => {
            const threats = alive.map((m) => threat(ctx, f, m));
            const hit = threats.filter((t) => t.frac >= 0.6).length / Math.max(1, alive.length);
            const immediateKo = Math.max(0, ...threats.map((t) => t.ko));
            const boosts = ['atk', 'spa', 'spe'].reduce((x, k) => x + Math.max(0, f.real.boosts[k] || 0), 0);
            const profile = speciesProfile(f.real.speciesRec, ctx.data);
            const revealed = [...f.kn.moves].map(norm);
            const strategic = Math.min(0.32, 0.08 * Number(profile.tw || revealed.includes('tailwind')) +
                0.08 * Number(profile.tr || revealed.includes('trickroom')) + 0.07 * Number(profile.redirect || revealed.some((m) => ['followme', 'ragepowder'].includes(m))) +
                0.05 * Number(profile.disrupt || revealed.some((m) => ['taunt', 'encore', 'haze', 'partingshot'].includes(m))) + 0.06 * profile.setterStrength);
            f.danger = 1 + DANGER * hit + 0.12 * Math.min(4, boosts) + 0.2 * speedSetterChance(ctx, f) + 0.4 * immediateKo + strategic;
        });
    }

    // ================================================================== candidate generation
    function moveCandidates(ctx, mine, u) {
        const a = u.req, out = []; const mon = u.evalMon || u.mon; const ally = mine.find((x) => x !== u);
        const allyReal = ally ? (ally.evalMon || ally.mon) : null;
        const push = (c) => {
            const mv = c.moveIndex >= 0 && u.mon.moves[c.moveIndex];
            const last = u.mon.moveHistory && u.mon.moveHistory.slice(-1)[0];
            if (mv && last && last.outcome === 'failed' && last.turn === ctx.battle.turn - 1 && last.move === mv.name &&
                (!last.target || !c.target || (last.target.side === c.target.side && last.target.slot === c.target.slot))) c.self -= 22;
            if (mv && u.mon.illusion) {
                const decoy = ctx.data.species(u.mon.illusion.species);
                const plausible = decoy && (decoy.Moves || []).some((n) => norm(n) === norm(mv.name));
                const ko = Math.max(0, ...(c.hits || []).map((h) => h.ko * h.p));
                if (!plausible) c.self -= 12 * (1 - ko);
            }
            c.u = u; out.push(c);
        };
        const moves = a.moves.filter((m) => !m.disabledReason);
        if (!moves.length && a.struggle) { push({ kind: 'move', moveIndex: -1, target: null, self: -20, hits: [], tag: 'struggle' }); }
        moves.forEach((mq) => {
            const mv = mon.moves[mq.index]; const rec = mv.rec; const inf = info(ctx, rec);
            if (ctx.pb._moveRestriction(u.mon, mv)) return;
            if (inf.hand.noop) { push({ kind: 'move', moveIndex: mq.index, target: mq.needsTarget ? mq.targets[0] || null : null, self: -30, hits: [], tag: 'noop' }); return; }
            if ((inf.hand.firstTurnOnly || (inf.eff.protection && inf.eff.protection.firstTurnOnly) || ['fakeout', 'firstimpression'].includes(inf.key)) &&
                (u.mon.enteredTurn + 1 !== ctx.battle.turn || u.mon.moveActions > 0)) return; // would fail
            if (inf.key === 'lastresort' && !lastResortReady(u.mon)) return;
            if (!inf.described && inf.isStatus) return; // engine would log "unimplemented" and fail
            const targets = mq.needsTarget ? mq.targets : [null];
            if (isDamaging(rec)) {
                damagingCandidates(ctx, mine, u, mon, mq, rec, inf, targets, ally, allyReal, push);
            } else statusCandidates(ctx, mine, u, mon, mq, rec, inf, targets, ally, allyReal, push);
        });
        return out;
    }

    function lastResortReady(mon) {
        const others = mon.moves.filter((m) => norm(m.name) !== 'lastresort');
        return others.length > 0 && others.every((m) => mon.usedMoves && mon.usedMoves.has(m.name));
    }
    function lastResortUnlockValue(ctx, mon) {
        const move = mon.moves.find((m) => norm(m.name) === 'lastresort');
        if (!move || !isDamaging(move.rec)) return 0;
        let best = 0;
        ctx.foes.forEach((f) => {
            const c = calc(ctx, mon, f.def, move.rec, true);
            if (c) best = Math.max(best, (c.mean + 0.65 * c.ko) * accOf(ctx, move.rec) * (1 - abilityImmunity(f, ctx.pb.moveTypeOf(mon, move.rec), mon)));
        });
        return Math.min(70, best * 55);
    }

    function allyHasThreat(ctx, ally) {
        if (!ally || ally.mon.fainted) return false;
        const mon = ally.evalMon || ally.mon;
        return ally.mon.moves.some((mv) => {
            if (!isDamaging(mv.rec) || mv.pp <= 0 || ctx.pb._moveRestriction(ally.mon, mv)) return false;
            const inf = info(ctx, mv.rec);
            if ((inf.hand.firstTurnOnly || ['fakeout', 'firstimpression'].includes(inf.key)) &&
                (ally.mon.enteredTurn + 1 !== ctx.battle.turn || ally.mon.moveActions > 0)) return false;
            if (inf.key === 'lastresort' && !lastResortReady(ally.mon)) return false;
            return ctx.foes.some((f) => {
                const c = calc(ctx, mon, f.def, mv.rec, false);
                return c && c.mean > 0 && abilityImmunity(f, ctx.pb.moveTypeOf(mon, mv.rec), mon) < 1;
            }) && surv(ally, mv.rec) > 0.05;
        });
    }
    function healRecipientSurvival(ctx, healer, recipient, rec) {
        if (!recipient || recipient.mon.fainted) return 0;
        const pKo = recipient.killAt ? recipient.killAt(prioOf(ctx, healer, rec)) : recipient.pKillAll || recipient.pKill || 0;
        return Math.max(0, 1 - pKo);
    }
    function guardedTargetPenalty(ctx, mon, rec, hits) {
        if (hits.length !== 1 || ctx.foes.length < 2) return 0;
        const h = hits[0], guard = pProtect(ctx, h.f);
        if (guard < 0.3 || h.mean <= 0) return 0;
        const key = 'guardTarget|' + mon.uid + '|' + !!mon.mega + '|' + rec.name + '|' + h.f.uid;
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const value = (r, f, spread) => {
            const c = calc(ctx, mon, f.def, r, !spread); if (!c) return 0;
            return (Math.min(1, c.mean) + 0.4 * c.ko) * accOf(ctx, r) *
                (1 - abilityImmunity(f, ctx.pb.moveTypeOf(mon, r), mon)) * (1 - pProtect(ctx, f)) *
                (1 - priorityBlockProb(ctx, mon, f, prioOf(ctx, mon, r)));
        };
        let alternative = Math.max(0, ...ctx.foes.filter((f) => f !== h.f && pProtect(ctx, f) < guard - 0.1).map((f) => value(rec, f, false)));
        mon.moves.forEach((mv) => {
            if (mv.pp <= 0 || !isDamaging(mv.rec)) return;
            const inf = info(ctx, mv.rec), tt = ctx.pb.targetTypeFor(mon, inf);
            if (tt !== 'allAdjacentFoes' && tt !== 'allAdjacent') return;
            if (ctx.pb._moveRestriction(mon, mv)) return;
            alternative = Math.max(alternative, ctx.foes.reduce((s, f) => s + value(mv.rec, f, true), 0) - (tt === 'allAdjacent' ? 0.3 : 0));
        });
        const penalty = 18 * guard * Math.min(1, Math.max(0, alternative) / Math.max(0.1, h.mean * h.p));
        ctx.cache.set(key, penalty); return penalty;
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
        else if (k === 'costar') v = 20;
        else if (k === 'noguard') v = holder.moves.some((m) => OHKO_MOVES.has(norm(m.name))) ? 95 : 22;
        return v;
    }

    /** Evaluate targeting our own ally with a damaging move (heal like Pollen Puff, or beneficial ability/item proc like Beat Up + Justified). */
    function allyTriggerCandidate(ctx, mine, u, mon, mq, rec, inf, tAlly, ally, allyReal, type, prio, push) {
        const acc = accOf(ctx, rec);
        const s = surv(u, rec);
        // 1) Ally-healing damaging move (e.g. Pollen Puff)
        if (inf.eff.heal && inf.eff.heal.target === 'ally') {
            const miss = 1 - hpFrac(allyReal);
            if (miss > 0.15 && allyHasThreat(ctx, ally)) {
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
        const suckMod = sucker ? Math.max(0.12, 1 - Math.max(0, ...live.map((f) => {
            const revealedStatus = [...f.kn.moves].some((n) => { const r = ctx.data.move(n); return r && r.damage_class === 'Status'; });
            const setup = f.kn.moves.size < 4 && poolHas(f.real.speciesRec, ['swordsdance', 'nastyplot', 'dragondance', 'calmmind', 'recover', 'roost', 'protect', 'tailwind', 'trickroom']) ? 0.12 : 0;
            const switchP = opponentSwitchPlan(ctx, f, mine, null).probability;
            return Math.min(0.8, pProtect(ctx, f) + (revealedStatus ? 0.18 : setup) + switchP);
        }))) : 1;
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
            (e.status || []).forEach((g) => { if (g.target !== 'user') s += statusValue(ctx, f, g.status, rec, mon) * ((g.chance == null ? 100 : g.chance) / 100) * 0.6; });
            if (typeof e.flinch === 'number') s += (12 * e.flinch / 100) * actsBefore(ctx, mon, rec, f) * (1 - fb);
            if (e.drain && c) s += c.mean * 100 * frac(e.drain) * 0.5;
            if (e.recoil && e.recoil.of !== 'max_hp' && c && norm(mon.ability || '') !== 'rockhead') s -= c.mean * 100 * frac(e.recoil.fraction || [1, 4]) * 0.6;
            const abPen = absorbPenalty(ctx, mon, f, type);
            return s * acc2 - abPen * (1 - pProtect(ctx, f)) * surv(u, rec) * (rawIm > 0 ? 1 : 0);
        };
        const hitOn = (f, solo) => {
            const priBlk = priorityBlockProb(ctx, mon, f, prio);
            if (priBlk >= 0.99) return { f, mean: 0, min: 0, max: 0, ko: 0, p: 0, sec: -12, prioBlocked: true };
            if (inf.eff.fixedDamage && inf.eff.fixedDamage.kind === 'ohko') {
                const mold = MOLD_BREAKER_ABILITIES.has(norm(mon.ability || ''));
                const guaranteed = norm(mon.ability || '') === 'noguard' || abilityChance(f, ['noguard']) >= 0.99;
                const im = (type === 'Ground' && !ctx.battle.isGrounded(f.def)) || (type === 'Normal' && f.def.types.includes('Ghost')) || (type === 'Ice' && f.def.types.includes('Ice')) ? 0 : 1;
                const sturdyP = !mold ? abilityChance(f, ['sturdy']) : 0;
                const ohkoAcc = guaranteed ? 1 : acc;
                const protMod = bypassProt ? 1 : 1 - pProtect(ctx, f);
                const land = ohkoAcc * protMod * (1 - priBlk) * im * (1 - sturdyP) * redirectMod(ctx, f, spread, mon, type, inf);
                return { f, mean: im ? 1 : 0, min: im ? 1 : 0, max: im ? 1 : 0, ko: im ? 1 : 0, p: land * surv(u, rec), land, protectProb: bypassProt ? 0 : pProtect(ctx, f), rolls: [f.real.maxHp], sec: 0, before: actsBefore(ctx, mon, rec, f), breaksProtect: false, acc: ohkoAcc, multiHit: false };
            }
            const c = calc(ctx, mon, f.def, rec, solo);
            const mold = MOLD_BREAKER_ABILITIES.has(norm(mon.ability || ''));
            const im = mold ? 1 : 1 - abilityImmunity(f, type, mon);
            if (!c || im <= 0) return { f, mean: 0, min: 0, max: 0, ko: 0, p: 0, sec: -absorbPenalty(ctx, mon, f, type) };
            const typeMod = ctx.BC.getTypeModifier(type, f.def.types);
            const wonderGuard = !mold && type !== 'None' && typeMod <= 1 ? abilityChance(f, ['wonderguard']) : 0;
            const protMod = bypassProt ? 1 : 1 - pProtect(ctx, f);
            const land = acc * protMod * suckMod * (1 - priBlk) * im * (1 - wonderGuard) * mults * redirectMod(ctx, f, spread, mon, type, inf);
            let p = land * surv(u, rec);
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
            return { f, mean, min, max, ko, p, land: commanderUid ? 0 : land, protectProb: bypassProt ? 0 : pProtect(ctx, f), rolls: c.rolls, commanderUid, commanderP, sec: sec(f, c, p, im), before: FLAGS.targeting ? actsBefore(ctx, mon, rec, f) : 0, breaksProtect: inf.key === 'feint', acc, multiHit };
        };
        const finish = (hits, target, extra, allyHit) => {
            const exp = hits.reduce((s, h) => s + h.mean * h.p, 0);
            let selfP = selfPart + hits.reduce((s, h) => s + h.sec, 0) + (extra || 0);
            if (!spread && !bypassProt && inf.key !== 'feint') selfP -= guardedTargetPenalty(ctx, mon, rec, hits);
            // Even a failed Fake Out attempt unlocks Last Resort after the user moves.
            if (mon.moves.length === 2 && mon.moves.some((m) => norm(m.name) === 'lastresort') && !lastResortReady(u.mon) &&
                !(mon.usedMoves && mon.usedMoves.has(rec.name))) selfP += lastResortUnlockValue(ctx, mon) * surv(u, rec);
            if (FLAGS.support && inf.eff.forceSwitch && inf.eff.forceSwitch.target === 'user') {
                const land = hits.length ? Math.max(...hits.map((h) => h.p)) : 0;
                selfP += land * pivotValue(ctx, mine, u);
            }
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
        const pull = others.some((g) => g.real.volatiles && (g.real.volatiles.followMe || (g.real.volatiles.ragePowder && !(FLAGS.targeting && noPowder))));
        let keep = pull ? 0 : 1;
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
        const list = abilityWeights(f); const phys = sp.Attack >= sp['Sp.Atk'];
        let base = 3 * st;
        if (g.stat === 'atk') base = (phys ? 13 : 3) * st;
        else if (g.stat === 'spa') base = (sp['Sp.Atk'] > sp.Attack ? 13 : 3) * st;
        else if (g.stat === 'spe') {
            const cur = f.real.boosts.spe || 0; const flips = orderFlips(ctx, f, stageMult(Math.max(-6, cur - st)) / stageMult(cur));
            base = flips ? 14 * flips : ctx.battle.field.trickRoom ? -3 : 3 * st;
        } else if (g.stat === 'def' || g.stat === 'spd') base = 5 * st;
        if (!MOLD_BREAKER_ABILITIES.has(norm(user.ability || '')) && list.length) {
            let mult = 0;
            list.forEach(([ab, probability]) => {
                const R = dropReactionOf(ctx.data, ab);
                if (!R) { mult += probability; return; }
                if (R.block === 'all' || (Array.isArray(R.block) && R.block.includes(g.stat))) return;
                if (R.invert) mult -= 1.5 * probability;
                else if (R.reflect) mult -= 1.2 * probability;
                else if (R.gain) {
                    const gainStat = Object.keys(R.gain)[0];
                    const threatW = (gainStat === 'atk' && phys) || (gainStat === 'spa' && !phys) ? 3.5 : 1.5;
                    mult -= threatW * probability;
                } else mult += probability;
            });
            return base * mult;
        }
        return base;
    }
    function statusValue(ctx, f, status, rec, user) {
        const m = f.def; if (m.status) return 0; const t = m.types; const F = ctx.battle.field;
        const hasBalloon = !!(f.kn && f.kn.item && norm(f.kn.item) === 'airballoon' && !f.kn.itemConsumed);
        const grounded = !t.includes('Flying') && !hasBalloon && abilityChance(f, ['levitate', 'eelevate']) < 0.5;
        if (F.terrain === 'misty' && grounded) return 0; if (F.terrain === 'electric' && grounded && status === 'slp') return 0;
        const ignore = user && (MOLD_BREAKER_ABILITIES.has(norm(user.ability || '')) || (norm(user.ability || '') === 'myceliummight' && rec.damage_class === 'Status'));
        const chance = (keys) => ignore ? 0 : abilityChance(f, keys, user);
        const immuneMult = 1 - chance(STATUS_IMMUNE_ALL);
        const revealed = [...f.kn.moves].map((n) => ctx.data.move(n)).filter((r) => r && isDamaging(r));
        const physPower = revealed.filter((r) => r.damage_class === 'Physical').reduce((n, r) => n + (r.power || 0), 0);
        const specPower = revealed.filter((r) => r.damage_class === 'Special').reduce((n, r) => n + (r.power || 0), 0);
        const phys = physPower + specPower ? physPower / (physPower + specPower) : f.real.speciesRec.Attack >= f.real.speciesRec['Sp.Atk'] ? 0.75 : 0.25;
        const tactical = Math.max(0.75, Math.min(1.35, 0.82 + 0.24 * Math.min(1, f.threatTotal || 0.35) + 0.12 * ((f.danger || 1) - 1)));
        if (status === 'slp') {
            const sleepImm = ['insomnia', 'vitalspirit', 'sweetveil'].reduce((none, a) => none * (1 - chance([a])), 1);
            return 55 * sleepImm * immuneMult * tactical;
        }
        if (status === 'par') { if (t.includes('Electric') || (norm(rec.name) === 'thunderwave' && t.includes('Ground'))) return 0; return Math.max(4, 26 + 16 * orderFlips(ctx, f, 0.5)) * (1 - chance(['limber'])) * immuneMult * tactical; }
        if (status === 'brn') { if (t.includes('Fire')) return 0; const burnImm = ['guts', 'magicguard', 'waterveil', 'waterbubble', 'flareboost', 'thermalexchange'].reduce((none, a) => none * (1 - chance([a])), 1); return (phys * (24 + 34 * Math.min(1, f.threatTotal || 0.5)) + (1 - phys) * 9) * burnImm * immuneMult * tactical; }
        if (status === 'psn' || status === 'tox') return (t.includes('Poison') || t.includes('Steel') ? 0 : 18) * (1 - chance(['immunity', 'pastelveil', 'poisonheal'])) * immuneMult * tactical;
        if (status === 'confusion') return 12 * (1 - chance(['owntempo'])) * tactical; return 6 * tactical;
    }
    function statusBlockPenalty(ctx, user, f, rec, inf) {
        const uk = norm(user.ability || '');
        const mold = MOLD_BREAKER_ABILITIES.has(uk) || uk === 'myceliummight';
        if (f.real.volatiles && f.real.volatiles.substitute && !inf.sound && !inf.hand.bypassSub && uk !== 'infiltrator') return { block: 1, pen: 0 };
        if (inf.tags && inf.tags.includes('Powder')) {
            const block = f.def.types.includes('Grass') || (f.kn.item && norm(f.kn.item) === 'safetygoggles') ? 1 : mold ? 0 : abilityChance(f, ['overcoat'], user);
            if (block > 0) return { block, pen: 0 };
        }
        if (inf.sound && !mold) { const block = abilityChance(f, ['soundproof'], user); if (block > 0) return { block, pen: 0 }; }
        if (!mold) {
            const gag = abilityChance(f, ['goodasgold']);
            const bounce = abilityChance(f, ['magicbounce']);
            if (gag >= 0.99) return { block: 1, pen: 0 };
            if (bounce > 0) return { block: Math.min(1, gag + bounce), pen: -35 * bounce };
            if (gag > 0) return { block: gag, pen: 0 };
        }
        return { block: 0, pen: 0 };
    }

    function boostSweepValue(ctx, u, mon, changes) {
        const boosts = Object.assign({}, mon.boosts), next = Object.assign({}, boosts);
        changes.forEach((g) => { next[g.stat] = Math.max(-6, Math.min(6, (next[g.stat] || 0) + g.stages)); });
        const boosted = Object.assign({}, mon, { boosts: next });
        let gain = 0;
        ctx.foes.forEach((f) => {
            let oldBest = 0, newBest = 0;
            mon.moves.forEach((mv) => {
                if (!isDamaging(mv.rec) || mv.pp <= 0 || ctx.pb._moveRestriction(u.mon, mv)) return;
                const type = ctx.pb.moveTypeOf(mon, mv.rec), im = 1 - abilityImmunity(f, type, mon);
                if (im <= 0) return;
                const before = calc(ctx, mon, f.def, mv.rec, true), after = calc(ctx, boosted, f.def, mv.rec, true);
                if (!before || !after) return;
                const acc = accOf(ctx, mv.rec) * im;
                oldBest = Math.max(oldBest, (before.mean + 0.65 * before.ko) * acc);
                newBest = Math.max(newBest, (after.mean + 0.65 * after.ko) * acc);
            });
            gain += Math.max(0, newBest - oldBest) * 58 * (f.danger || 1) * (0.75 + 0.25 * (f.share || 0.5));
        });
        return Math.min(75, gain);
    }
    function setupCounterPenalty(ctx, mon, rec, changes, sweepGain) {
        const positive = changes.some((g) => g.stages > 0);
        if (!positive) return 0;
        const checks = ['haze', 'clearsmog', 'roar', 'whirlwind', 'dragontail', 'circlethrow'];
        let risk = 0;
        ctx.foes.forEach((f) => checks.forEach((key) => { risk += supportMoveChance(ctx, f, key) * (hasRevealed(f, [key]) ? 1 : 0.55); }));
        const prev = norm(mon.lastMove || '');
        if (prev && ['setup', 'speed', 'protect'].includes(prev)) ctx.foes.forEach((f) => { risk += supportMoveChance(ctx, f, 'encore') * 0.6; });
        const tauntable = rec && rec.damage_class === 'Status';
        if (tauntable) ctx.foes.forEach((f) => { risk += supportMoveChance(ctx, f, 'taunt') * 0.35; });
        return Math.min(0.55, risk) * Math.min(38, 8 + 0.45 * sweepGain);
    }

    function statusCandidates(ctx, mine, u, mon, mq, rec, inf, targets, ally, allyReal, push) {
        const key = inf.key; const e = inf.eff; const h = inf.hand; const b = ctx.battle; const F = b.field;
        const effTarget = ctx.pb.targetTypeFor(mon, inf);
        const base = { kind: 'move', moveIndex: mq.index, hits: [], rec };
        const add = (target, self, tag, extra) => {
            if (FLAGS.support && e.forceSwitch && e.forceSwitch.target === 'user') {
                const f = target && target.side === ctx.foeSide && ctx.foes.find((x) => x.slot === target.slot);
                const block = f ? statusBlockPenalty(ctx, mon, f, rec, inf).block : 0;
                self += pivotValue(ctx, mine, u) * s * accOf(ctx, rec) * (1 - block);
            }
            push(Object.assign({}, base, { target, self, tag }, extra || {}));
        };
        const s = surv(u, rec); const myCond = b.sides[ctx.me].cond;
        const firstTurn = mon.moveActions === 0;
        const prio = prioOf(ctx, mon, rec);
        // ---- protection
        if (e.protection && e.protection.scope !== 'team' && e.protection.class !== 'survive') {
            // Prevented damage and KOs are scored once in the joint forecast.
            const residual = mon.volatiles && (mon.volatiles.leechSeed || mon.volatiles.yawn) ? -0.1 : 0;
            if (mon.protectCount > 0) return; // never twice in a row (the real success chance is 1/3, so a repeat is a wasted turn)
            add(null, boardValue({ ctx, mon, tempo: residual - 0.2 }), 'protect', { protectChance: 1 }); return;
        }
        if (e.protection && e.protection.scope === 'team') {
            if (e.protection.class === 'multi_target_only') {
                const spreadThreat = ctx.foes.reduce((sum, f) => sum + Math.max(0, ...(threat(ctx, f, allyReal || mon).options || []).filter((o) => o.spread).map((o) => o.hit * Math.min(1, o.frac + 0.65 * o.ko))), 0);
                add(null, Math.min(26, 38 * spreadThreat) - 4, 'wideguard', { protectChance: 1 }); return;
            }
            if (e.protection.class === 'priority_only') {
                const prioThreat = ctx.foes.reduce((sum, f) => sum + Math.max(0, ...(threat(ctx, f, allyReal || mon).options || []).filter((o) => o.priority > 0).map((o) => o.hit * Math.min(1, o.frac + 0.65 * o.ko))), 0);
                const protectChance = 1 / Math.pow(3, Math.min(mon.protectCount || 0, 6));
                add(null, Math.min(24, 36 * prioThreat) - 4, 'quickguard', { protectChance }); return;
            }
        }
        if (e.protection) { add(null, 3, 'noop'); return; }
        // ---- speed control
        if (key === 'tailwind') {
            if (myCond.tailwind) return; const v = tailwindValue(ctx);
            const prankBonus = isPrank(mon, rec) && v > 0 ? 12 : 0;
            add(null, v * (1 - u.pKill * 0.7) + (b.turn <= 2 && v > 0 ? 6 : 0) + prankBonus, 'speed', { speedFx: { mine: 2 } }); return;
        }
        if (key === 'trickroom') {
            add(null, Math.max(-20, trickRoomValue(ctx)) * (1 - u.pKillAll * 0.8) - (u.pFake > 0 ? 10 : 0), 'speed', { speedFx: { trickRoom: true } }); return;
        }
        // ---- doubles support & ally-interaction status moves
        if (key === 'helpinghand') { if (allyReal) add({ side: ctx.me, slot: allyReal.slot }, 0, 'hh'); return; }
        if (key === 'coaching' && allyReal) {
            const boostVal = (18 * offenseSplit(allyReal) + 8) * worth(ctx, allyReal) * s;
            add(null, boostVal, 'support', { allyBoost: { atk: 1, def: 1 } }); return;
        }
        if (key === 'entrainment') {
            const myAb = norm(mon.ability || '');
            if (NO_SWAP_ABILITIES.has(myAb)) { add(null, -20, 'noop'); return; }
            if (allyReal) {
                const alAb = norm(allyReal.ability || '');
                if (!NO_SWAP_ABILITIES.has(alAb) && norm(allyReal.item || '') !== 'abilityshield') {
                    const dv = abilityUtility(ctx, mon.ability, allyReal) - abilityUtility(ctx, allyReal.ability, allyReal);
                    add({ side: ctx.me, slot: allyReal.slot }, dv * s, dv > 15 ? 'entrainment' : 'misc');
                }
            }
            targets.filter((t) => t && t.side === ctx.foeSide).forEach((t) => {
                const f = ctx.foes.find((x) => x.slot === t.slot); if (!f) return;
                if (f.kn.item && norm(f.kn.item) === 'abilityshield') { add(t, -15, 'misc'); return; }
                const list = abilityWeights(f);
                const foeHasNoGuardBoost = myAb === 'noguard' && (mon.moves.some((m) => OHKO_MOVES.has(norm(m.name))) || (allyReal && allyReal.moves.some((m) => OHKO_MOVES.has(norm(m.name)))));
                const dv = list.reduce((sum, [fab, probability]) => {
                    if (NO_SWAP_ABILITIES.has(norm(fab))) return sum - 15 * probability;
                    return sum + (abilityUtility(ctx, fab, f.atk) - abilityUtility(ctx, mon.ability, f.atk) + (foeHasNoGuardBoost ? 85 : 0)) * probability;
                }, 0);
                add({ side: t.side, slot: t.slot }, dv * s * (1 - pProtect(ctx, f)), dv > 15 ? 'status' : 'misc');
            });
            return;
        }
        if (key === 'doodle') {
            targets.filter((t) => t && t.side === ctx.foeSide).forEach((t) => {
                const f = ctx.foes.find((x) => x.slot === t.slot); if (!f) return;
                const list = abilityWeights(f);
                const dv = list.reduce((sum, [fab, probability]) => {
                    const fk = norm(fab);
                    if (NO_SWAP_ABILITIES.has(fk)) return sum - 15 * probability;
                    const selfGain = NO_SWAP_ABILITIES.has(norm(mon.ability || '')) ? 0 : (abilityUtility(ctx, fab, mon) - abilityUtility(ctx, mon.ability, mon));
                    const allyGain = allyReal && !NO_SWAP_ABILITIES.has(norm(allyReal.ability || '')) ? (abilityUtility(ctx, fab, allyReal) - abilityUtility(ctx, allyReal.ability, allyReal)) : 0;
                    return sum + (selfGain + allyGain) * probability;
                }, 0);
                add({ side: t.side, slot: t.slot }, dv * s * (1 - pProtect(ctx, f)), dv > 15 ? 'support' : 'misc');
            });
            return;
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
                const list = abilityWeights(f);
                const dv = list.reduce((sum, [fab, probability]) => {
                    if (NO_SWAP_ABILITIES.has(norm(fab))) return sum - 15 * probability;
                    const mineGain = abilityUtility(ctx, fab, mon) - abilityUtility(ctx, mon.ability, mon);
                    const foeLoss = abilityUtility(ctx, fab, f.atk) - abilityUtility(ctx, mon.ability, f.atk);
                    return sum + (mineGain + foeLoss) * probability;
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
            let physical = 0, special = 0;
            ctx.foes.forEach((f) => mine.forEach((ally) => {
                const options = threat(ctx, f, ally.evalMon || ally.mon).options || [];
                physical += Math.max(0, ...options.filter((o) => o.physical).map((o) => o.hit * (o.frac + 0.65 * o.ko)));
                special += Math.max(0, ...options.filter((o) => !o.physical).map((o) => o.hit * (o.frac + 0.65 * o.ko)));
            }));
            const totalThreat = physical + special, physShare = totalThreat ? physical / totalThreat : 0.5;
            const share = h.side === 'reflect' ? physShare : h.side === 'lightScreen' ? 1 - physShare : 1;
            const durationValue = 1 + 0.4 * Math.min(1.5, totalThreat);
            add(null, ((8 + 26 * share) * durationValue + (isPrank(mon, rec) ? 4 : 0)) * (1 - u.pKill * 0.6), 'screen'); return;
        }
        if (h.weather || h.terrain) {
            const cur = h.weather ? F.weather : F.terrain; const want = h.weather || h.terrain; if (cur === want) return;
            if (h.weather && F.primal) { add(null, -30, 'misc'); return; }
            let v = 5 + terrainGain(ctx, want);
            if (h.weather) v = 3 + weatherGain(ctx, want) + (isPrank(mon, rec) ? 2 : 0);
            add(null, v * (1 - u.pKill * 0.6), 'field'); return;
        }
        if (h.hazard) {
            const fc = b.sides[1 - ctx.me].cond;
            if ((h.hazard !== 'spikes' && h.hazard !== 'toxicSpikes' && fc[h.hazard]) || (h.hazard === 'spikes' && (fc.spikes || 0) >= 3) || (h.hazard === 'toxicSpikes' && (fc.toxicSpikes || 0) >= 2)) return;
            add(null, hazardSetupValue(ctx, h.hazard, fc), 'hazard'); return;
        }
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
            const sweep = boostSweepValue(ctx, u, mon, sc);
            v += 0.55 * sweep - setupCounterPenalty(ctx, mon, rec, sc, sweep);
            v *= s * (hpFrac(mon) >= 0.5 ? 1 : 0.6) * (u.inc >= 0.7 ? 0.4 : 1); add(null, v, 'setup'); return;
        }
        // ---- healing
        if (e.heal && (e.heal.target === 'user' || e.heal.target === 'replacement' || e.heal.target === 'user_and_allies') && !e.status) {
            const miss = 1 - hpFrac(mon); const f = frac(e.heal.fraction) || 0.5; const gain = Math.min(f, miss);
            const al = e.heal.target === 'user_and_allies' && allyReal ? Math.min(f, 1 - hpFrac(allyReal)) : 0;
            const allySurvival = al > 0.1 ? healRecipientSurvival(ctx, mon, ally, rec) : 0;
            const own = gain * 100 * worth(ctx, mon) * s * (u.inc > hpFrac(mon) + gain ? 0.5 : 1) * (miss > 0.12 ? 1 : 0);
            const part = al > 0.1 && allyHasThreat(ctx, ally) ? al * 100 * worth(ctx, allyReal) * allySurvival * 0.9 : 0;
            add(null, own + part, 'heal'); return;
        }
        if (key === 'healpulse' && allyReal) { const m2 = 1 - hpFrac(allyReal), survives = healRecipientSurvival(ctx, mon, ally, rec); if (m2 > 0.15 && allyHasThreat(ctx, ally) && survives > 0.05) add({ side: ctx.me, slot: allyReal.slot }, Math.min(0.5, m2) * 100 * worth(ctx, allyReal) * survives * s * 0.9, 'heal'); return; }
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
        const inflicts = (e.status || []).filter((g) => g.target !== 'user'); const debuffs = sc.filter((g) => g.target === 'target' && g.stages < 0);
        if (inflicts.length || debuffs.length) {
            if (!inflicts.length && debuffs.length && allyReal && targets.some((t) => t && t.side === ctx.me && t.slot === allyReal.slot) && !allyReal.abilitySuppressed && norm(allyReal.ability || '') === 'contrary') {
                const physAl = offenseSplit(allyReal);
                const appliedBoost = {};
                let gain = 0;
                debuffs.forEach((g) => {
                    const inv = -g.stages;
                    const cur = allyReal.boosts[g.stat] || 0;
                    const d = Math.min(6 - cur, inv);
                    if (d <= 0) return;
                    appliedBoost[g.stat] = d;
                    if (g.stat === 'atk') gain += d * (10 + 24 * physAl) * worth(ctx, allyReal);
                    else if (g.stat === 'spa') gain += d * (10 + 24 * (1 - physAl)) * worth(ctx, allyReal);
                    else if (g.stat === 'spe') gain += d * (F.trickRoom ? -6 : 12);
                    else if (g.stat === 'def' || g.stat === 'spd') gain += d * 9;
                });
                if (gain > 8) {
                    const cv = gain * accOf(ctx, rec) * s * (hpFrac(allyReal) >= 0.35 ? 1 : 0.45);
                    add({ side: ctx.me, slot: allyReal.slot }, cv, 'allyTrigger', { allyBoost: appliedBoost });
                }
            }
            if (buffs.length) {
                eachFoe((f) => {
                    const sp = f.real.speciesRec; const physF = sp.Attack >= sp['Sp.Atk'];
                    const buffPen = buffs.reduce((x, g) => x + ((g.stat === 'atk' && physF) || (g.stat === 'spa' && !physF) ? 24 * g.stages : 4 * g.stages), 0);
                    return inflicts.reduce((x, g) => x + statusValue(ctx, f, g.status, rec, mon), 0) + debuffs.reduce((x, g) => x + debuffValue(ctx, mon, f, g), 0) - buffPen;
                });
            } else {
                eachFoe((f) => inflicts.reduce((x, g) => x + statusValue(ctx, f, g.status, rec, mon), 0) + debuffs.reduce((x, g) => x + debuffValue(ctx, mon, f, g), 0));
            }
            return;
        }
        if (h.volatile === 'taunt') {
            eachFoe((f) => {
                if ((f.real.volatiles && f.real.volatiles.taunt) || itemChance(ctx, f, ['assaultvest']) >= 0.99) return 0;
                const targetBlock = abilityChance(f, ['oblivious'], mon);
                const sideBlock = 1 - ctx.foes.reduce((p, allyFoe) => p * (1 - abilityChance(allyFoe, ['aromaveil'], mon)), 1);
                const block = 1 - (1 - targetBlock) * (1 - sideBlock);
                return (hasRevealed(f, ['tailwind', 'trickroom', 'followme', 'ragepowder', 'fakeout', 'reflect', 'lightscreen', 'protect', 'detect', 'wideguard']) || (f.kn.moves.size < 4 && poolHas(f.real.speciesRec, ['tailwind', 'trickroom', 'followme', 'ragepowder'])) ? 24 + 8 * (f.threatTotal > 0.5 ? 1 : 0) : 5) * (1 - block) * (0.6 + 0.4 * actsBefore(ctx, mon, rec, f));
            }); return;
        }
        if (h.volatile === 'encore') {
            eachFoe((f) => {
                if (f.real.volatiles && f.real.volatiles.encore) return 0;
                const sideBlock = 1 - ctx.foes.reduce((p, allyFoe) => p * (1 - abilityChance(allyFoe, ['aromaveil'], mon)), 1);
                const l = f.kn.lastMove && ctx.data.move(f.kn.lastMove); if (!l) return 0; const k = norm(l.name);
                const value = k === 'fakeout' || k === 'firstimpression' ? 60 : info(ctx, l).eff.protection ? 36 : l.damage_class === 'Status' ? 30 : 3;
                return value * (1 - sideBlock);
            }); return;
        }
        if (key === 'quash') {
            eachFoe((f) => {
                if (!allyReal) return 4;
                const faster = outspeeds(ctx, speedOf(ctx, f.atk), speedOf(ctx, allyReal)) >= 0.5 ? 1 : 0; let off = 0;
                allyReal.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, allyReal, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec)); });
                return (6 + faster * 34 * Math.min(1, 0.5 + off) * Math.min(1, (f.threatTotal || 0.3) + 0.3)) * (0.3 + 0.7 * actsBefore(ctx, mon, rec, f));
            }); return;
        }
        if (h.volatile === 'leechSeed') { eachFoe((f) => (f.def.types.includes('Grass') || (f.real.volatiles && f.real.volatiles.leechSeed) ? 0 : 16)); return; }
        if (h.volatile === 'yawn') { eachFoe((f) => (f.def.status || (f.real.volatiles && f.real.volatiles.yawn) || statusValue(ctx, f, 'slp', rec, mon) === 0 ? 0 : 14)); return; }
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
            mon.moves.forEach((mv) => { if (!isDamaging(mv.rec) || info(ctx, mv.rec).hand.noop) return; const c = calc(ctx, mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec) * (1 - abilityImmunity(f, ctx.pb.moveTypeOf(mon, mv.rec), mon))); });
            const t = threatFn ? threatFn(f) : threat(ctx, f, mon).frac;
            const first = outspeeds(ctx, speedOf(ctx, mon), speedOf(ctx, f.atk));
            sc += Math.min(1.2, off) - 0.9 * Math.min(1.2, t) + (first - 0.5) * 0.3;
        });
        return sc + 0.3 * archOf(ctx, mon).util; // disruption / support is a reason to be on the field even with no damage
    }
    function hazardFrac(ctx, mon) {
        if (norm(mon.item || '') === 'heavydutyboots' && !mon.itemConsumed) return 0;
        const c = ctx.battle.sides[ctx.me].cond; let h = 0;
        if (ctx.battle.abilityKey(mon) === 'magicguard') return 0;
        if (c.stealthRock) h += eff(ctx, 'Rock', ctx.battle.typesOf(mon)) / 8;
        if (c.spikes && ctx.battle.isGrounded(mon)) h += [0, 1 / 8, 1 / 6, 1 / 4][Math.min(3, c.spikes)];
        return h;
    }
    function hazardSetupValue(ctx, hazard, foeCond) {
        const bench = ctx.foeBench || [];
        if (!bench.length && !ctx.reserve) return -8;
        const observedSwitchRate = ctx.K.opponent.switches / Math.max(1, ctx.K.opponent.switches + ctx.K.opponent.moves);
        const entries = Math.min(2.4, 0.35 + 0.48 * bench.length + 0.55 * observedSwitchRate);
        const profiles = bench.length ? bench : ctx.foes.map((f) => ({ speciesRec: f.real.speciesRec, types: ctx.pb.typesOf(f.real) }));
        let effect = 0;
        profiles.forEach((p) => {
            const sp = p.speciesRec, types = p.types || [sp.Type_1, sp.Type_2].filter((t) => t && t !== 'None');
            const items = FLAGS.usage && USAGE_MODEL ? USAGE_MODEL.list(sp.Name, 'items') : [];
            const boots = items.reduce((n, [name, chance]) => n + (norm(name) === 'heavydutyboots' ? chance : 0), 0);
            const abilities = (Array.isArray(sp.Ability) ? sp.Ability : [sp.Ability]).filter(Boolean);
            const abilityUsage = FLAGS.usage && USAGE_MODEL ? USAGE_MODEL.list(sp.Name, 'abilities') : [];
            const chance = (name) => abilityUsage.length ? abilityUsage.reduce((n, [a, p]) => n + (norm(a) === name ? p : 0), 0) : abilities.filter((a) => norm(a) === name).length / Math.max(1, abilities.length);
            const levitate = chance('levitate') + chance('eelevate');
            const balloon = items.reduce((n, [name, ch]) => n + (norm(name) === 'airballoon' ? ch : 0), 0);
            const grounded = !types.includes('Flying') && levitate < 0.5 && balloon < 0.5;
            const magicGuard = chance('magicguard');
            if (hazard === 'stealthRock') effect += (1 - boots) * (1 - magicGuard) * eff(ctx, 'Rock', types) / 8;
            else if (hazard === 'spikes' && grounded) effect += (1 - boots) * (1 - magicGuard) * [1 / 8, 1 / 6, 1 / 4][Math.min(2, foeCond.spikes || 0)];
            else if (hazard === 'toxicSpikes' && grounded && !types.some((t) => t === 'Poison' || t === 'Steel') && !(chance('immunity') + chance('pastelveil') + chance('purifyingsalt'))) effect += (1 - boots) * (foeCond.toxicSpikes >= 1 ? 0.24 : 0.16);
            else if (hazard === 'stickyWeb' && grounded) effect += 0.16;
        });
        effect /= Math.max(1, profiles.length);
        const switches = entries * (0.65 + 0.7 * observedSwitchRate);
        const scale = hazard === 'stickyWeb' ? 82 : hazard === 'toxicSpikes' ? 105 : 92;
        const existing = hazard === 'spikes' ? foeCond.spikes || 0 : hazard === 'toxicSpikes' ? foeCond.toxicSpikes || 0 : 0;
        const value = 5 + Math.min(34, scale * effect * switches);
        return value * (existing ? 0.8 : 1);
    }
    function entryConditionCost(ctx, mon) {
        if ((norm(mon.item || '') === 'heavydutyboots' && !mon.itemConsumed) || !ctx.battle.isGrounded(mon)) return 0;
        const c = ctx.battle.sides[ctx.me].cond, types = ctx.battle.typesOf(mon);
        const status = c.toxicSpikes && !mon.status && !types.some((t) => ['Poison', 'Steel'].includes(t)) && !['immunity', 'purifyingsalt', 'comatose'].includes(ctx.battle.abilityKey(mon)) ? 8 : 0;
        return status + (c.stickyWeb ? 10 : 0);
    }
    // Recent withdrawals include pivots. Read only public events and stop at the
    // previous turn so long battles do not make candidate evaluation expensive.
    function switchMargin(ctx, u, bm) {
        const key = 'switchHistory|' + u.slot;
        if (!ctx.cache.has(key)) {
            const sequence = [], withdrawn = [];
            (ctx.battle.log || []).forEach((e) => {
                if (e.kind !== 'switch' || e.side !== ctx.me || e.slot !== u.slot || e.turn < ctx.battle.turn - 6) return;
                if (/was withdrawn\./.test(e.text)) withdrawn.push({ uid: e.mon, turn: e.turn });
                else if (/sent out|sent in/.test(e.text)) sequence.push({ uid: e.mon, turn: e.turn });
            });
            const cycle = sequence.length >= 3 && sequence.slice(-1)[0].uid === sequence.slice(-3)[0].uid;
            ctx.cache.set(key, { withdrawn, sequence, cycle });
        }
        const recent = ctx.cache.get(key), swaps = recent.sequence.length;
        const returned = recent.withdrawn.some((e) => e.uid === bm.uid && e.turn >= ctx.battle.turn - 3);
        // Penalize repeated changes and a longer A -> B -> A loop, while letting a real matchup improvement clear the margin.
        return 10 + Math.min(14, Math.max(0, swaps - 1) * 3) + (returned ? 10 : 0) + (recent.cycle ? 12 : 0);
    }
    function positionValue(ctx, mon, incoming, hazard = 0) {
        const hp = hpFrac(mon), remaining = Math.max(0, hp - hazard);
        const lethal = remaining <= 0 ? 1 : Math.min(1, incoming.ko + (1 - incoming.ko) * Math.max(0, 1 - remaining / Math.max(0.001, hp)) * Math.min(1, incoming.inc));
        return 24 * matchup(ctx, mon) - boardValue({ ctx, mon, hp: Math.min(remaining, incoming.inc * hp) + Math.min(hp, hazard), ko: lethal }) - entryConditionCost(ctx, mon);
    }
    function priorityPressure(options) {
        return Math.max(0, ...options.filter((o) => o.priority > 0).map((o) => {
            const twoHit = Math.max(0, Math.min(1, (o.frac - 0.45) / 0.55));
            return Math.min(1, Math.max(o.ko || 0, 0.45 * twoHit));
        }));
    }
    function priorityRisk(ctx, mon) {
        const key = 'priorityRisk|' + mon.uid + '|' + mon.hp + '|' + !!mon.mega;
        if (!ctx.cache.has(key)) ctx.cache.set(key, Math.max(0, ...ctx.foes.map((f) => priorityPressure(threat(ctx, f, mon).options || []))));
        return ctx.cache.get(key);
    }
    function supportToPreserve(ctx, mon) {
        const a = archOf(ctx, mon);
        return a.disrupt || a.tw || a.tr || a.redirect ? Math.min(1, 0.5 + a.util) : 0;
    }
    function sacrificeBonus(activeRisk, reserveRisk, support, activeWorth, reserveWorth) {
        return 22 * activeRisk * support * Math.max(0, Math.min(1, activeWorth - reserveWorth)) *
            Math.max(0, Math.min(1, 1 + activeRisk - reserveRisk));
    }
    // Match the engine's residual order so a weather KO cannot be rescued by
    // healing that would occur later in the turn. HP is in actual hit points.
    function residualOutcome(b, mon, hp, switching) {
        const max = mon.maxHp, ab = b.abilityKey(mon), item = b.itemKey(mon), types = b.typesOf(mon), v = switching ? {} : (mon.volatiles || {});
        let status = mon.status;
        let weather = b.effectiveWeather(), turns = b.field.weatherTurns;
        if (switching) { const setter = SETTER_ABILITY[ab]; if (setter && setter !== weather) { weather = setter; turns = 5; } }
        if (weather && !b.field.primal) { turns--; if (turns <= 0) weather = null; }
        const indirect = ab !== 'magicguard', amount = (n) => Math.max(1, Math.floor(max * n));
        const hurt = (n) => { if (hp > 0 && indirect) hp = Math.max(0, hp - n); };
        const heal = (n) => { if (hp > 0) hp = Math.min(max, hp + n); };
        if (weather) {
            if (weather === 'sand' && !types.some((t) => ['Rock', 'Ground', 'Steel'].includes(t)) &&
                !['sandforce', 'sandrush', 'sandveil', 'overcoat'].includes(ab) && item !== 'safetygoggles') hurt(amount(1 / 16));
            if (weather === 'hail' && !types.includes('Ice') && !['icebody', 'snowcloak', 'slushrush', 'overcoat'].includes(ab) && item !== 'safetygoggles') hurt(amount(1 / 16));
        }
        if (v.nightmare && (mon.status === 'slp' || ab === 'comatose')) hurt(amount(0.25));
        if (b.sides[mon.side].cond.seaOfFire && !types.includes('Fire')) hurt(amount(0.125));
        const wish = b.sides[mon.side].cond.wish;
        if (wish && wish.turns <= 1 && wish.slot === mon.slot) heal(wish.amount);
        if (b.field.terrain === 'grassy' && b.isGrounded(mon)) heal(amount(1 / 16));
        // Match Items.update's residual timing: berries trigger after terrain healing, before Leech Seed/status damage.
        if (b.itemActive(mon) && b.canEatBerry(mon)) {
            const berry = item, ripen = ab === 'ripen' ? 2 : 1;
            let berryHeal = 0;
            let berryEaten = false;
            if (berry === 'sitrusberry' && hp <= max / 2) berryHeal = Math.floor(max / 4) * ripen;
            else if (berry === 'oranberry' && hp <= max / 2) berryHeal = 10 * ripen;
            else if (['figyberry', 'wikiberry', 'magoberry', 'aguavberry', 'iapapaberry'].includes(berry) && hp <= max / (ab === 'gluttony' ? 2 : 4)) berryHeal = Math.floor(max / 3) * ripen;
            const cure = { chestoberry: ['slp'], cheriberry: ['par'], pechaberry: ['psn', 'tox'], rawstberry: ['brn'], aspearberry: ['frb'] };
            if (berryHeal) { heal(berryHeal); berryEaten = true; }
            if ((berry === 'lumberry' && (status || v.confusion)) || (cure[berry] && cure[berry].includes(status))) { status = null; berryEaten = true; }
            if (berryEaten && ab === 'cheekpouch') heal(Math.floor(max / 3));
        }
        if (item === 'leftovers' || (item === 'blacksludge' && types.includes('Poison'))) heal(amount(1 / 16));
        else if (item === 'blacksludge') hurt(amount(1 / 8));
        if (v.aquaRing || v.ingrain) heal(amount(1 / 16));
        if (v.leechSeed) { const src = b.sides[v.leechSeed.side].active[v.leechSeed.slot]; if (src && !src.fainted) hurt(amount(1 / 8)); }
        if (v.cursed) hurt(amount(0.25));
        if (status === 'psn' || status === 'tox') {
            if (ab === 'poisonheal') heal(amount(1 / 8));
            else hurt(amount(status === 'psn' ? 1 / 8 : (switching ? 1 : mon.toxicN || 1) / 16));
        }
        if (status === 'brn') hurt(amount(ab === 'heatproof' ? 1 / 32 : 1 / 16));
        if (status === 'frb') hurt(amount(1 / 16));
        if (v.saltCure) hurt(amount(types.some((t) => t === 'Steel' || t === 'Water') ? 1 / 4 : 1 / 8));
        const weatherNow = weather;
        if (weatherNow === 'rain' && ['raindish', 'dryskin'].includes(ab)) heal(amount(ab === 'dryskin' ? 1 / 8 : 1 / 16));
        if (['snow', 'hail'].includes(weatherNow) && ab === 'icebody') heal(amount(1 / 16));
        if (weatherNow === 'sun' && ['dryskin', 'solarpower'].includes(ab)) hurt(amount(1 / 8));
        return hp;
    }
    function residualScore(ctx, mon, hp, switching) {
        if (hp <= 0) return 0;
        const end = residualOutcome(ctx.pb, mon, hp, switching);
        return boardValue({ ctx, mon, hp: (end - hp) / mon.maxHp, ko: end <= 0 ? -1 : 0 });
    }
    function stayPosition(ctx, u) {
        const mon = u.evalMon || u.mon, v = mon.volatiles || {};
        // Losing the active Pokemon to Perish Song has a real board cost.
        const perish = v.perish && v.perish.turns <= 1 ? 65 : 0;
        const sleep = v.yawn && v.yawn.turns <= 1 && !mon.status ? 12 : 0;
        const status = mon.status === 'slp' || mon.status === 'frz' ? 12 : 0;
        const risk = priorityRisk(ctx, mon);
        const hpAfter = Math.max(0, mon.hp * (1 - u.inc));
        return 24 * matchup(ctx, mon) - boardValue({ ctx, mon, hp: Math.min(hpFrac(mon), u.inc * hpFrac(mon)), ko: u.pKillAll == null ? u.pKill : u.pKillAll }) - perish - sleep - status - 14 * risk * supportToPreserve(ctx, mon) + residualScore(ctx, mon, hpAfter, false) * (1 - (u.pKillAll || 0));
    }
    function switchPosition(ctx, mine, u, bm) {
        const key = 'switchPosition|' + u.mon.uid + '|' + bm.uid;
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const ally = mine.find((x) => x !== u), mon = u.evalMon || u.mon;
        const incoming = forecastReplacement(ctx, mine, u, bm), hz = hazardFrac(ctx, bm);
        const hpAfter = Math.max(0, bm.hp * (1 - incoming.inc) - hz * bm.maxHp);
        const value = positionValue(ctx, bm, incoming, hz) + entrySwitchValue(ctx, bm, mon, ally && (ally.evalMon || ally.mon)) - 14 * priorityRisk(ctx, bm) + residualScore(ctx, bm, hpAfter, true) * (1 - incoming.ko);
        ctx.cache.set(key, value);
        return value;
    }
    /** Entry-effect value when switching `bm` in (replacing `outMon`, alongside `allyMon`). */
    function entrySwitchValue(ctx, bm, outMon, allyMon) {
        let v = setterGain(ctx, bm, outMon);
        const ab = norm(bm.ability || '');
        if (ab === 'illusion') {
            const decoy = ctx.battle.illusionDecoy(bm, outMon && outMon.slot != null ? outMon.slot : null);
            if (decoy) {
                const lure = ctx.foes.reduce((sum, f) => {
                    const stab = ctx.pb.typesOf(f.atk);
                    const real = Math.max(0, ...stab.map((t) => Math.min(4, eff(ctx, t, ctx.pb.typesOf(bm)))));
                    const shown = Math.max(0, ...stab.map((t) => Math.min(4, eff(ctx, t, ctx.pb.typesOf(decoy)))));
                    return sum + Math.max(-1, Math.min(1, (shown - real) / 2));
                }, 0) / Math.max(1, ctx.foes.length);
                v += 12 * lure;
                if (decoy !== outMon && ctx.battle.sides[ctx.me].active.includes(decoy)) v -= 10;
                if (archOf(ctx, decoy).setter || norm(decoy.ability) === 'intimidate') v -= 5;
            }
        }
        if (ab === 'intimidate' && FLAGS.counterLead) {
            ctx.foes.forEach((f) => {
                if (f.real.volatiles && f.real.volatiles.substitute) return;
                const sp = f.real.speciesRec; const phys = sp.Attack >= sp['Sp.Atk'] ? 1 : 0.25;
                const list = abilityWeights(f);
                let mult = 0;
                list.forEach(([a, probability]) => { mult += -dropOutcome(dropReactionOf(ctx.data, a), phys, { atk: -1 }) * probability; });
                v += 30 * mult;
            });
        }
        if (ab === 'hospitality' && allyMon && !allyMon.fainted && FLAGS.support) {
            const miss = 1 - hpFrac(allyMon);
            if (miss > 0.08) v += Math.min(0.25, miss) * 100 * worth(ctx, allyMon);
        }
        if (ab === 'commander' && allyMon && !allyMon.fainted && /^Dondozo/.test(allyMon.baseRec.Name) && !(allyMon.volatiles && allyMon.volatiles.commanded)) {
            // Commander trades one action for boosts on the Dondozo partner.
            const room = ['atk', 'spa', 'def', 'spd', 'spe'].reduce((n, st) => n + Math.min(2, 6 - (allyMon.boosts[st] || 0)), 0);
            v += 4 * room * hpFrac(allyMon) * worth(ctx, allyMon);
        }
        if (ab === 'costar' && allyMon && !allyMon.fainted) {
            const phys = offenseSplit(bm), tr = !!ctx.battle.field.trickRoom;
            let boostScore = 0;
            ['atk', 'def', 'spa', 'spd', 'spe'].forEach((st) => {
                const b = allyMon.boosts[st] || 0;
                if (!b) return;
                if (st === 'atk') boostScore += b * (10 + 18 * phys);
                else if (st === 'spa') boostScore += b * (10 + 18 * (1 - phys));
                else if (st === 'spe') boostScore += b * (tr ? -6 : 10);
                else boostScore += b * 8;
            });
            v += boostScore * hpFrac(bm) * worth(ctx, bm);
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
        const stay = stayPosition(ctx, u);
        const boosts = Object.values(mon.boosts).reduce((s, v) => s + Math.max(0, v), 0);
        const lostAction = Math.max(0, ...cands.filter((c) => c && c.kind === 'move').map((c) => c.self + (c.hits || []).reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p + 0.65 * h.ko * h.p), 0)));
        const tempoCost = 12 + Math.min(20, 4 * boosts) + Math.min(28, 0.28 * lostAction);
        req.bench.forEach((bq) => {
            const bm = ctx.battle.sides[ctx.me].team[bq.teamIdx];
            const save = sacrificeBonus(priorityRisk(ctx, mon), priorityRisk(ctx, bm), supportToPreserve(ctx, mon), worth(ctx, mon), worth(ctx, bm));
            const heroSwitchBonus = (norm(mon.ability || '') === 'zerotohero' && /^Palafin/.test(mon.baseRec.Name) && !mon.hero && bm && !bm.fainted) ? 55 : 0;
            const gain = switchPosition(ctx, mine, u, bm) - stay + save + heroSwitchBonus;
            const margin = switchMargin(ctx, u, bm);
            if (!force && gain <= margin + tempoCost) return;
            cands.push({ kind: 'switch', teamIdx: bq.teamIdx, u, self: gain - margin - tempoCost, hits: [], tag: 'switch', bm });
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
    // Rank within tactical roles. A low solo score cannot displace the only
    // guard, pivot or speed-control option before partners are considered.
    function pruneCandidates(ctx, candidates) {
        const groups = new Map();
        const solo = (c) => c.self + c.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0);
        const role = (c) => {
            if (c.kind === 'switch') return 'switch';
            if (c.tag === 'attack') {
                const target = c.spread ? 'spread' : c.target ? c.target.side + '.' + c.target.slot : 'other';
                const key = c.rec ? norm(c.rec.name) : '';
                const pivot = c.rec && info(ctx, c.rec).eff.forceSwitch && info(ctx, c.rec).eff.forceSwitch.target === 'user';
                const special = key === 'fakeout' ? 'fakeout' : pivot ? 'pivot' : (c.prio || 0) > 0 ? 'priority' : 'attack';
                return special + ':' + target;
            }
            // Keep distinct speed modes, and targeted disruption on each foe.
            if (c.tag === 'speed' || c.tag === 'redirect') return c.tag + ':' + (c.rec ? norm(c.rec.name) : '');
            if (['status', 'support'].includes(c.tag) && c.target) return c.tag + ':' + c.target.side + '.' + c.target.slot;
            return c.tag || 'other';
        };
        candidates.forEach((c) => {
            const k = role(c); if (!groups.has(k)) groups.set(k, []);
            groups.get(k).push(c);
        });
        const keep = new Set();
        groups.forEach((cs) => {
            cs.sort((a, b) => solo(b) - solo(a));
            // Keep enough alternatives for a move that only becomes strong
            // when paired with the other slot's action.
            cs.slice(0, 3).forEach((c) => keep.add(c));
            cs.filter((c) => c.hits.some((h) => h.commanderUid)).forEach((c) => keep.add(c));
        });
        return candidates.filter((c) => keep.has(c));
    }

    // Compare the joint forecast with each slot's independent defensive action.
    // This captures partner protection and disruption in board-state units.
    function retargetedThreat(ctx, choices, joint) {
        if (!choices.length) return 0;
        const mine = choices.map((c) => c.u);
        const unprotected = choices.map((c) => c.tag === 'protect' ? { ...c, tag: 'idle' } : c);
        const base = forecastIncoming(ctx, mine, unprotected, null, false);
        const after = joint || forecastIncoming(ctx, mine, choices, null, true);
        return base.reduce((v, b, i) => {
            const mon = choices[i].kind === 'switch' && choices[i].bm ? choices[i].bm : choices[i].u.evalMon || choices[i].u.mon;
            return v + boardValue({ ctx, mon, hp: (b.inc - after[i].inc) * hpFrac(mon), ko: b.ko - after[i].ko });
        }, 0);
    }

    function nextHitRisk(options, remaining) {
        if (remaining <= 0) return 1;
        return Math.max(0, ...options.map((o) => {
            const rolls = o.rolls || [o.min || 0, o.max || 0];
            return (o.hit == null ? 1 : o.hit) * rolls.filter((v) => v >= remaining).length / Math.max(1, rolls.length);
        }));
    }
    // Estimate whether a survivor is in range next turn. A KO on a weaker foe
    // can remove that pressure, while Protect can leave both foes on the field.
    function followUpPressure(ctx, choices, after) {
        return choices.reduce((score, c, i) => {
            if (c.kind === 'switch' || !c.u || !after[i]) return score;
            const mon = c.u.evalMon || c.u.mon, remaining = 1 - after[i].inc;
            if (remaining <= 0) return score;
            let risk = 0;
            ctx.foes.forEach((f) => {
                const ko = Math.max(0, ...choices.flatMap((a) => a.hits.filter((h) => h.f === f).map((h) => h.ko * h.p)));
                const options = c.u.thr[f.uid].options || [];
                risk = Math.max(risk, (1 - ko) * nextHitRisk(options, remaining));
            });
            const key = 'followWorth|' + mon.uid + '|' + !!mon.mega;
            if (!ctx.cache.has(key)) ctx.cache.set(key, worth(ctx, mon));
            return score - 12 * (1 - after[i].ko) * risk * ctx.cache.get(key);
        }, 0);
    }
    function boardAdvantage(ctx) {
        if (ctx.cache.has('boardAdvantage')) return ctx.cache.get('boardAdvantage');
        const b = ctx.battle, own = b.sides[ctx.me].bring.filter((m) => !m.fainted).length;
        const foe = Math.min(b.rules.bring || 4, b.sides[ctx.foeSide].team.length) - b.faintedCount(ctx.foeSide);
        const hp = (ms) => ms.filter((m) => m && !m.fainted).reduce((s, m) => s + hpFrac(m), 0);
        const v = own > foe ? 1 : own < foe ? 0 : Math.max(0, Math.min(1, (hp(b.sides[ctx.me].active) - hp(b.sides[ctx.foeSide].active) - 0.1) / 0.6));
        ctx.cache.set('boardAdvantage', v); return v;
    }
    function protectWinCondition(ctx, c) {
        const mon = c.u.evalMon || c.u.mon;
        if ((c.u.pKillAll || 0) < 0.4) return false;
        const alive = ctx.battle.sides[ctx.me].bring.filter((m) => !m.fainted && m.uid !== mon.uid);
        return !alive.length || worth(ctx, mon) > Math.max(...alive.map((m) => worth(ctx, m))) + 0.15;
    }

    /** Tail-risk estimate for plausible joint foe attacks that can KO a chosen survivor. */
    function catastrophicResponsePenalty(ctx, choices, after) {
        let penalty = 0;
        choices.forEach((c, i) => {
            if (!c || c.kind === 'switch' || !c.u || !after[i] || after[i].ko >= 0.98) return;
            const mon = c.u.evalMon || c.u.mon, remaining = Math.max(0, 1 - after[i].inc);
            if (remaining <= 0) return;
            const response = [];
            ctx.foes.forEach((f) => {
                const options = c.u.thr[f.uid] && c.u.thr[f.uid].options || [];
                let best = null;
                options.forEach((o) => {
                    const before = c.rec ? actsBefore(ctx, mon, c.rec, f) : 0;
                    let p = (o.hit || 0) * before;
                    if (c.tag === 'protect') p *= 1 - (c.protectChance == null ? 1 : c.protectChance);
                    if (c.tag === 'wideguard' && o.spread) p *= 1 - (c.protectChance == null ? 1 : c.protectChance);
                    const h = choices.find((a) => a && a.tag === 'attack' && a.hits && a.hits.some((x) => x.f === f && x.ko > 0.7));
                    if (h) { const hit = h.hits.find((x) => x.f === f); p *= 1 - Math.min(0.95, hit.p * actsBefore(ctx, h.u.evalMon || h.u.mon, h.rec, f)); }
                    const candidate = { damage: o.max || o.mean || 0, p };
                    if (p > 0 && (!best || candidate.damage * candidate.p > best.damage * best.p)) best = candidate;
                });
                if (best) response.push(best);
            });
            response.sort((a, b) => b.damage - a.damage);
            let tail = response.length && response[0].damage >= remaining ? response[0].p : 0;
            for (let a = 0; a < response.length; a++) for (let b = a + 1; b < response.length; b++) {
                if (response[a].damage + response[b].damage >= remaining) tail = Math.max(tail, 0.7 * response[a].p * response[b].p);
            }
            const uncertainty = Math.max(0, tail - after[i].ko);
            penalty += 32 * uncertainty * worth(ctx, mon);
        });
        return penalty;
    }

    function pairScore(ctx, cs) {
        let total = 0; const choices = cs.filter(Boolean);
        const mine = choices.map((c) => c.u);
        const priorities = choices.map((c) => c.kind === 'switch' ? 6 : c.rec ? prioOf(ctx, c.u.evalMon || c.u.mon, c.rec) : 0);
        const before = forecastIncoming(ctx, mine, choices, priorities);
        const real = choices.map((c, i) => {
            const partner = choices.find((x) => x !== c);
            const survival = (1 - before[i].ko) * (1 - Math.min(0.6, c.u.pFake || 0));
            const hits = c.hits.map((h) => {
                if (h.commanderUid && commanderCanBeHit(ctx, c, partner, h)) return { ...h, p: h.commanderP };
                if (h.land == null) return h;
                const protect = pProtect(ctx, h.f, cs), baseProtect = h.protectProb || 0;
                const adjustedLand = h.land * (1 - protect) / Math.max(0.05, 1 - baseProtect);
                return { ...h, land: adjustedLand, p: adjustedLand * survival };
            });
            return Object.assign({}, c, { hits });
        });
        real.forEach((c) => { total += c.self; });
        ctx.foes.forEach((f) => {
            const support = opponentSupportPlan(ctx, f, real);
            if (support.score > 0) total -= Math.min(32, support.score);
        });
        const hhBoost = new Map();
        const protectBroken = new Set();
        real.forEach((c) => {
            const p = real.find((x) => x !== c);
            total += dynamicBonus(ctx, c, p);
            const attack = p && p.tag === 'attack' ? p.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0) : 0;
            if (c.tag === 'hh') {
                if (p && p.tag === 'attack') { hhBoost.set(p, true); total -= 2; }
                else total -= 35;
            }
            if (c.tag === 'allyTrigger' && p && ['protect', 'switch', 'noop'].includes(p.tag)) total -= 120;
            if (c.tag === 'redirect' && p) {
                const effR = c.effRedir == null ? 1 : c.effRedir;
                total += effR * (p.tag === 'attack' ? 0.2 * attack + 8 : p.tag === 'setup' || p.tag === 'speed' ? 20 : p.tag === 'protect' ? -30 : 0);
            }
            if (c.tag === 'attack' && c.rec && norm(c.rec.name) === 'fakeout' && p && (p.tag === 'setup' || p.tag === 'speed')) total += 16;
            if (c.tag === 'speed' && c.rec && norm(c.rec.name) === 'trickroom' && p && p.tag === 'protect') {
                total += (ctx.trMode === 'hard' || p.u.inc >= 0.35 ? 18 : 10);
            }
            if (c.tag === 'entrainment' && p && p.tag === 'attack' && p.rec && OHKO_MOVES.has(norm(p.rec.name))) {
                total += 55;
            }
            if (c.hits) c.hits.forEach((h) => { if (h.breaksProtect && h.p > 0.3) protectBroken.add(h.f.uid); });
            if (c.allyHit && p) {
                if (p.tag === 'protect') { /* partner Protects: 0 friendly fire */ }
                else if (p.kind === 'switch' && p.bm) {
                    const immune = !p.bm.abilitySuppressed && ((IMMUNITY_ABILITIES[c.allyHit.type] || []).includes(norm(p.bm.ability || '')) || norm(p.bm.ability || '') === 'telepathy');
                    const sc = immune ? null : calc(ctx, c.u.evalMon || c.u.mon, p.bm, c.allyHit.rec, false);
                    if (sc) {
                        const value = worth(ctx, p.bm);
                        total -= boardValue({ ctx, mon: p.bm, hp: Math.min(1, sc.mean) * hpFrac(p.bm) * value, ko: sc.ko * value });
                    }
                } else {
                    const ah = c.allyHit;
                    const value = worth(ctx, ah.mon);
                    total -= boardValue({ ctx, mon: ah.mon, hp: Math.min(1, ah.mean) * hpFrac(ah.mon) * value, ko: ah.ko * value });
                }
            }
        });
        if (real.length === 2) {
            const [x, y] = real;
            const advantage = boardAdvantage(ctx);
            if (x.tag === 'protect' && y.tag === 'protect') {
                const win = protectWinCondition(ctx, x) || protectWinCondition(ctx, y);
                const trEdge = speedEdge(ctx, true, 1, 1), normalEdge = speedEdge(ctx, false, 1, 1);
                const trStall = ctx.battle.field.trickRoom > 0 && ctx.battle.field.trickRoom <= 2
                    ? 34 * Math.max(0, normalEdge - trEdge) : 0;
                const tailwindStall = ctx.battle.sides[ctx.foeSide].cond.tailwind === 1 ? 15 : 0;
                const penalty = 65 + 15 * advantage - (win ? 30 : 0) - trStall - tailwindStall;
                total -= Math.max(8, penalty);
            }
            real.forEach((c) => {
                if (c.tag !== 'attack') return;
                const pressure = Math.max(0, ...c.hits.map((h) => h.p * Math.min(1, h.mean + 0.4 * h.ko)));
                total += 12 * advantage * pressure;
            });
            if ((x.tag === 'wideguard' && y.tag === 'wideguard') || (x.tag === 'quickguard' && y.tag === 'quickguard')) total -= 85;
            if (x.tag === 'switch' && y.tag === 'switch') total -= 18;
            if (x.tag === 'speed' && y.tag === 'speed') {
                const same = x.rec && y.rec && norm(x.rec.name) === norm(y.rec.name);
                total -= same ? 52 : 28;
            }
            if (x.tag === 'attack' && y.tag === 'attack' && x.rec && y.rec && norm(x.rec.name) === 'fakeout' && norm(y.rec.name) === 'fakeout' && x.target && y.target && x.target.slot === y.target.slot) total -= 55;
            if (x.kind === 'switch' && y.kind === 'switch' && x.teamIdx === y.teamIdx) return -1e9;
        }
        ctx.foes.forEach((f) => {
            const hs = [];
            real.forEach((c) => {
                const helpingHand = hhBoost.has(c);
                c.hits.forEach((h) => { if (h.f === f && h.p > 0) hs.push({ h, helpingHand, c }); });
            });
            if (!hs.length) return;
            let damage = emptyDamage(), early = emptyDamage();
            hs.forEach(({ h, helpingHand, c }) => {
                const protBoost = (!h.breaksProtect && protectBroken.has(f.uid)) ? 1 / Math.max(0.25, 1 - pProtect(ctx, f)) : 1;
                const p = Math.min(1, h.p * protBoost);
                let hit = { min: h.min, max: h.max, rolls: h.rolls };
                if (helpingHand && c.rec) {
                    const attacker = c.u.evalMon || c.u.mon;
                    const boosted = Object.assign({}, attacker, { volatiles: Object.assign({}, attacker.volatiles, { helpingHand: true }) });
                    const exact = calc(ctx, boosted, f.def, c.rec, !c.spread);
                    if (exact) hit = { min: exact.min, max: exact.max, rolls: exact.rolls };
                }
                damage = addDamage(damage, damageDistribution(hit, p));
                const before = c.rec ? actsBefore(ctx, c.u.evalMon || c.u.mon, c.rec, f) : 0;
                early = addDamage(early, damageDistribution(hit, p * before));
                if (h.breaksProtect && hs.length > 1) total += boardValue({ ctx, mon: f.real, tempo: 0.15 * pProtect(ctx, f) });
            });
            const d = damageSummary(damage), first = damageSummary(early).ko;
            const share = f.share == null ? 0.5 : f.share;
            const importance = (0.8 + 0.4 * share) * (f.danger || 1);
            total += importance * boardValue({ ctx, mon: f.real,
                hp: d.inc * hpFrac(f.real), ko: d.ko,
                tempo: FLAGS.targeting ? 0.65 * Math.min(1, f.threatTotal || 0.5) * first : 0
            });
        });
        const after = forecastIncoming(ctx, mine, real, null, true);
        total += retargetedThreat(ctx, real, after) + followUpPressure(ctx, real, after) - catastrophicResponsePenalty(ctx, real, after);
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
        let primaryMegaSlot = -1;
        const evalFn = () => {
            analyseMine(ctx, mine); foeShare(ctx, mine); dangerOf(ctx);
            mine.forEach((u) => {
                if (u.req.forced) { u.cands = [{ kind: 'forced', u, self: 0, hits: [], tag: 'forced' }]; return; }
                const cands = moveCandidates(ctx, mine, u);
                if (!cands.length && u.req.canSwitch) switchCandidates(ctx, mine, u, req, cands, true);
                if (!cands.length) cands.push(u.req.struggle ? { kind: 'move', moveIndex: -1, target: null, self: -20, hits: [], tag: 'struggle', u } : { kind: 'move', moveIndex: (u.req.moves.find((m) => !m.disabledReason) || { index: 0 }).index, target: null, self: -50, hits: [], tag: 'noop', u });
                switchCandidates(ctx, mine, u, req, cands);
                const clean = cands.filter(Boolean);
                u.cands = pruneCandidates(ctx, clean);
            });
            let best = [], bestV = -Infinity;
            const lists = mine.map((u) => u.cands);
            const combos = [];
            if (mine.length === 1) lists[0].forEach((c) => combos.push([c])); else lists[0].forEach((c0) => lists[1].forEach((c1) => combos.push([c0, c1])));
            combos.forEach((cs) => {
                const v = pairScore(ctx, cs);
                const teraValue = Math.max(0, ...cs.map((c) => c.u.req.canTera && !c.u.req.canMega ? teraAssessment(ctx, c.u, c) : 0));
                const dmaxValue = Math.max(0, ...cs.map((c) => c.u.req.canDynamax && !c.u.req.canMega ? dynamaxAssessment(ctx, c.u, c) : 0));
                const rankedValue = v + Math.max(teraValue, dmaxValue);
                if (ctx.collect) ctx.collect.push({ v: rankedValue, cs: cs.map((c) => ({ slot: c.u.slot, kind: c.kind, moveIndex: c.moveIndex, teamIdx: c.teamIdx, target: c.target || null })) });
                if (rankedValue > bestV + 1e-8) { bestV = rankedValue; best = [{ cs, v: rankedValue }]; }
                else if (Math.abs(rankedValue - bestV) <= 1e-8) best.push({ cs, v: rankedValue });
            });
            return { cs: best[best.length > 1 ? ctx.rand(best.length) : 0].cs, score: bestV };
        };
        const megaCandidates = mine.filter((u) => u.req.canMega && u.req.megaForme);
        const scenarios = megaCandidates.map((u) => u.slot);
        // Check healthy bench Pokemon that can also Mega Evolve (by Mega Stone or Dragon Ascent).
        const benchMegas = ctx.battle.sides[ctx.me].bring.filter((bm) => {
            if (!bm || bm.fainted || bm.slot !== null || bm.mega || bm.primal) return false;
            return !!(bm.item && ctx.data.megaFormeFor(bm.baseRec.Name, bm.item))
                || !!(ctx.data.moveMegaFormeFor && ctx.data.moveMegaFormeFor(bm.baseRec.Name, bm.moves));
        });
        const megaCandidateValue = (mon, formeName) => {
            const fm = makeMegaPreview(ctx, mon, formeName);
            const st = fm.stats || mon.stats;
            const off = Math.max(st.atk, st.spa);
            const spe = st.spe;
            const ab = norm(fm.ability || '');
            const preAb = norm(mon.ability || '');
            const GOOD_AB = ['hugepower', 'purepower', 'parentalbond', 'toughclaws', 'sheerforce', 'adaptability', 'aerilate', 'pixilate', 'refrigerate', 'speedboost', 'magicbounce', 'intimidate', 'shadowtag', 'prankster', 'regenerator', 'unburden', 'multiscale', 'levitate', 'eelevate', 'megasol', 'sandstream', 'drizzle', 'drought', 'snowwarning', 'psychicsurge', 'grassysurge', 'electricsurge', 'mistysurge', 'neutralizinggas'];
            const abBonus = (SETTER_ABILITY[ab] ? 22 : 0) + (GOOD_AB.includes(ab) ? 20 : 0);
            const preAbBonus = (SETTER_ABILITY[preAb] ? 18 : 0) + (GOOD_AB.includes(preAb) ? 16 : 0);
            const hp = hpFrac(mon);
            const opp = ctx.foes.length ? ctx.foes.reduce((s, f) => s + Math.max(...fm.moves.filter((m) => isDamaging(m.rec)).map((m) => eff(ctx, ctx.pb.moveTypeOf(fm, m.rec), f.def.types)).concat([1])), 0) / ctx.foes.length : 1;
            return (0.45 * off + 0.35 * spe + (abBonus - preAbBonus * 0.65) + 18 * opp) * (0.45 + 0.55 * hp);
        };
        const bestBenchMegaVal = benchMegas.reduce((best, bm) => {
            const f = (bm.item && ctx.data.megaFormeFor(bm.baseRec.Name, bm.item))
                || (ctx.data.moveMegaFormeFor && ctx.data.moveMegaFormeFor(bm.baseRec.Name, bm.moves));
            return f ? Math.max(best, megaCandidateValue(bm, f.Name)) : best;
        }, 0);
        // Always consider holding Mega (-1) when a bench Mega exists so the AI doesn't blindly burn Mega on the first lead.
        if (!scenarios.length || benchMegas.length) scenarios.push(-1);
        let selected = null;
        scenarios.forEach((slot) => {
            primaryMegaSlot = slot;
            mine.forEach((u) => { u.evalMon = u.slot === slot ? makeMegaPreview(ctx, u.mon, u.req.megaForme) : u.mon; });
            ctx.cache.clear();
            const megaMon = mine.find((u) => u.slot === slot && u.evalMon !== u.mon);
            const megaWx = megaMon ? SETTER_ABILITY[norm(megaMon.evalMon.ability || '')] : null;
            const result = megaWx && megaWx !== ctx.pb.effectiveWeather() && !ctx.battle.field.primal
                ? inWeather(ctx, megaWx, evalFn) : evalFn();
            let adjScore = result.score;
            if (slot >= 0 && megaMon && bestBenchMegaVal > 0) {
                const thisVal = megaCandidateValue(megaMon.mon, megaMon.req.megaForme);
                // Penalize burning the team's only Mega slot on a weaker / low-HP candidate while a stronger bench Mega is waiting.
                if (bestBenchMegaVal > thisVal + 6) adjScore -= Math.min(48, (bestBenchMegaVal - thisVal) * 1.15);
            }
            if (!selected || adjScore > selected.adjScore) selected = { ...result, adjScore, slot };
        });
        primaryMegaSlot = selected ? selected.slot : -1;
        mine.forEach((u) => { u.evalMon = u.slot === primaryMegaSlot ? makeMegaPreview(ctx, u.mon, u.req.megaForme) : u.mon; });
        ctx.cache.clear();
        // Restore the selected scenario's context before the final Tera decision.
        const chosenMega = mine.find((u) => u.slot === primaryMegaSlot && u.evalMon !== u.mon);
        const selectedWeather = chosenMega ? SETTER_ABILITY[norm(chosenMega.evalMon.ability || '')] : null;
        const chosen = selectedWeather && selectedWeather !== ctx.pb.effectiveWeather() && !ctx.battle.field.primal
            ? inWeather(ctx, selectedWeather, () => selected.cs) : selected.cs;
        // Mega / Tera / Dynamax
        const decisions = [null, null]; let megaDone = false, teraDone = false, dmaxDone = false;
        const order = mine.map((u, k) => {
            const c = chosen[k];
            const teraValue = u.req.canTera && !u.req.canMega ? teraAssessment(ctx, u, c) : 0;
            const dmaxValue = u.req.canDynamax && !u.req.canMega ? dynamaxAssessment(ctx, u, c) : 0;
            return { u, c, teraValue, dmaxValue, bestGimmick: Math.max(teraValue, dmaxValue) };
        }).sort((p, q) => Number(q.u.slot === primaryMegaSlot) - Number(p.u.slot === primaryMegaSlot) || q.bestGimmick - p.bestGimmick);
        order.forEach(({ u, c, teraValue, dmaxValue }) => {
            let d;
            if (c.kind === 'forced') d = { kind: 'forced' };
            else if (c.kind === 'switch') d = { kind: 'switch', teamIdx: c.teamIdx };
            else {
                d = { kind: 'move', moveIndex: c.moveIndex, target: c.target || null, mega: false, tera: false, dynamax: false };
                if (u.req.canMega && u.slot === primaryMegaSlot && !megaDone) { d.mega = true; megaDone = true; }
                else if (u.req.canTera && !teraDone && !d.mega && teraValue > 0 && teraValue >= dmaxValue) { d.tera = true; teraDone = true; }
                else if (u.req.canDynamax && !dmaxDone && !d.mega && !d.tera && dmaxValue > 0) { d.dynamax = true; dmaxDone = true; }
            }
            decisions[u.slot] = d;
        });
        return decisions;
    }
    function teraCloserValue(mon) {
        if (!mon.teraType || mon.fainted || mon.terastallized || mon.mega) return 0;
        const attacks = mon.moves.filter((m) => isDamaging(m.rec));
        const matching = attacks.some((m) => m.rec.type === mon.teraType);
        const setup = mon.moves.some((m) => ['swordsdance', 'nastyplot', 'dragondance', 'quiverdance', 'calmmind', 'bulkup', 'shellsmash'].includes(norm(m.name)));
        const power = Math.min(1, Math.max(mon.stats.atk, mon.stats.spa) / 180);
        const speed = Math.min(1, mon.stats.spe / 150);
        return hpFrac(mon) * (0.35 * power + 0.2 * speed + 0.25 * Number(matching) + 0.2 * Number(setup));
    }
    function teraAssessment(ctx, u, c) {
        const mon = u.evalMon || u.mon;
        if (!c || !c.rec || !mon.teraType || mon.terastallized || ['noop', 'struggle', 'allyTrigger'].includes(c.tag)) return 0;
        const key = 'teraValue|' + mon.uid + '|' + c.tag + '|' + c.rec.name + '|' + (c.target ? c.target.side + ':' + c.target.slot : '');
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        // Preserve original types for STAB. The simulator derives defensive
        // typing from the Terastallized flag.
        const tera = Object.assign({}, mon, { terastallized: true });
        const active = ctx.battle.sides[ctx.me].active.filter((m) => m && !m.fainted);
        const lineup = active.map((m) => ({
            mon: m, thr: Object.fromEntries(ctx.foes.map((f) => [f.uid, threat(ctx, f, m)]))
        }));
        const slot = active.findIndex((m) => m.uid === mon.uid);
        if (slot < 0) return 0;
        const after = lineup.map((v, i) => i === slot ? {
            mon: tera, thr: Object.fromEntries(ctx.foes.map((f) => [f.uid, threat(ctx, f, tera)]))
        } : v);
        const priorities = active.map((m, i) => i === slot ? prioOf(ctx, mon, c.rec) : 0);
        const beforeMove = forecastIncoming(ctx, lineup, null, priorities)[slot];
        const afterMove = forecastIncoming(ctx, after, null, priorities)[slot];
        const allBefore = forecastIncoming(ctx, lineup, null, null)[slot];
        const allAfter = forecastIncoming(ctx, after, null, null)[slot];
        let offense = 0, koBack = 0;
        if (c.tag === 'attack') c.hits.forEach((h) => {
            const normal = calc(ctx, mon, h.f.def, c.rec, !c.spread);
            const boosted = calc(ctx, tera, h.f.def, c.rec, !c.spread);
            if (!boosted) return;
            const land = h.land == null ? h.p : h.land;
            const oldDmg = normal ? Math.min(1, normal.mean) : 0;
            const oldKo = normal ? normal.ko : 0;
            offense += land * (Math.max(0, Math.min(1, boosted.mean) - oldDmg) + 0.65 * Math.max(0, boosted.ko - oldKo));
            koBack = Math.max(koBack, land * boosted.ko);
        });
        const defensiveFlip = c.tag === 'protect'
            ? allBefore.ko >= 0.5 && allAfter.ko <= 0.35
            : beforeMove.ko >= 0.85 && afterMove.ko <= 0.35;
        const emergency = defensiveFlip && (koBack >= 0.5 || allAfter.ko < 0.5);
        const defensive = defensiveFlip ? (c.tag === 'protect' ? allBefore.ko - allAfter.ko : beforeMove.ko - afterMove.ko) * (0.7 + 0.5 * koBack) : 0;
        const side = ctx.battle.sides[ctx.me];
        const back = side.bring.filter((m) => !side.active.includes(m) && !m.fainted);
        const bestBack = Math.max(0, ...back.map(teraCloserValue));
        const current = teraCloserValue(mon);
        const early = ctx.battle.turn <= 2 ? 1 : 0.35;
        const reserveCost = early * Math.max(0, bestBack - current) * 85;
        const embodyBonus = /^Ogerpon/i.test(mon.baseRec && mon.baseRec.Name) && !mon.terastallized ? 26 : 0;
        const value = emergency ? 100 * (defensive + offense) + embodyBonus : 100 * (defensive + offense) + embodyBonus - reserveCost - 8;
        ctx.cache.set(key, value);
        return value;
    }
    function wantTera(ctx, u, c) { return teraAssessment(ctx, u, c) > 0; }
    function dynamaxAssessment(ctx, u, c) {
        const mon = u.evalMon || u.mon;
        if (!u.req.canDynamax || !c || !c.rec || mon.dynamaxed || mon.mega || mon.primal || mon.terastallized) return 0;
        if (['noop', 'struggle', 'allyTrigger', 'switch'].includes(c.tag) || c.kind !== 'move') return 0;
        const key = 'dmaxValue|' + mon.uid + '|' + c.tag + '|' + c.rec.name + '|' + (c.target ? c.target.side + ':' + c.target.slot : '');
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        const hp = hpFrac(mon);
        if (hp < 0.25) { ctx.cache.set(key, 0); return 0; }
        const maxRec = ctx.battle._maxMoveRec ? ctx.battle._maxMoveRec(mon, c.rec) : c.rec;
        const maxName = norm(maxRec && maxRec.name || '');
        const isStatus = c.rec.damage_class === 'Status';
        let score = 0;
        // Max Move offensive/effect upside
        if (isStatus) {
            score += c.tag === 'protect' ? 4 : -15;
        } else {
            const oldBp = c.rec.power || 60;
            const newBp = maxRec.power || 130;
            score += Math.max(0, (newBp - oldBp) * 0.45);
            if (maxName === 'maxairstream') score += 28;
            else if (maxName === 'maxknuckle' || maxName === 'maxooze') score += 20;
            else if (maxName === 'maxsteelspike' || maxName === 'maxquake') score += 16;
            else if (maxName === 'maxstrike') score += 18;
            else if (['maxwyrmwind', 'maxflutterby', 'maxphantasm', 'maxdarkness'].includes(maxName)) score += 14;
            else if (['maxflare', 'maxgeyser', 'maxhailstorm', 'maxrockfall'].includes(maxName)) {
                const wantW = { maxflare: 'sun', maxgeyser: 'rain', maxhailstorm: 'snow', maxrockfall: 'sand' }[maxName];
                score += ctx.pb.effectiveWeather() === wantW ? 6 : 22;
            } else if (['maxlightning', 'maxovergrowth', 'maxmindstorm', 'maxstarfall'].includes(maxName)) {
                const wantT = { maxlightning: 'electric', maxovergrowth: 'grassy', maxmindstorm: 'psychic', maxstarfall: 'misty' }[maxName];
                score += ctx.battle.field.terrain === wantT ? 6 : 20;
            }
        }
        // 2x HP survival flip value
        const active = ctx.battle.sides[ctx.me].active.filter((m) => m && !m.fainted);
        const slot = active.findIndex((m) => m.uid === mon.uid);
        if (slot >= 0) {
            const lineup = active.map((m) => ({
                mon: m, thr: Object.fromEntries(ctx.foes.map((f) => [f.uid, threat(ctx, f, m)]))
            }));
            const inc = forecastIncoming(ctx, lineup, null, null)[slot];
            if (inc && inc.ko >= 0.5 && hp >= 0.35) score += 28 * Math.min(1, inc.ko);
        }
        // Prefer strong healthy sweepers; slightly conserve on turn 1-2 if a much stronger bench option exists
        const power = Math.min(1, Math.max(mon.stats.atk, mon.stats.spa) / 170);
        score += 18 * hp * (0.4 + 0.6 * power);
        // Ogerpon strongly prefers Terastallization (Embody Aspect + Tera Form)
        if (/^Ogerpon/i.test(mon.baseRec && mon.baseRec.Name) && u.req.canTera) score -= 40;
        const side = ctx.battle.sides[ctx.me];
        const back = side.bring.filter((m) => !side.active.includes(m) && !m.fainted);
        const myVal = hp * (0.5 + 0.5 * power);
        const bestBackVal = Math.max(0, ...back.map((m) => hpFrac(m) * (0.5 + 0.5 * Math.min(1, Math.max(m.stats.atk, m.stats.spa) / 170))));
        const early = ctx.battle.turn <= 2 ? 1 : 0.3;
        const reserveCost = early * Math.max(0, bestBackVal - myVal) * 55;
        const value = score - reserveCost - 10;
        ctx.cache.set(key, value);
        return value;
    }

    // ================================================================== forced switch-in
    function chooseSwitch(ctx, req) {
        const out = req.slots.map(() => null); const used = new Set();
        const pool = req.bench.slice();
        const activeAllies = ctx.battle.sides[ctx.me].active.filter((m) => m && !m.fainted);
        const lineup = activeAllies.map((mon) => ({ mon, slot: mon.slot,
            thr: Object.fromEntries(ctx.foes.map((f) => [f.uid, threat(ctx, f, mon)])) }));
        // A simultaneous double KO needs one joint replacement decision. Score
        // every legal pair on the resulting board so shared weaknesses and
        // setter/support combinations affect the choice.
        if (req.count > 1) {
            let best = null, bestValue = -Infinity;
            const chosen = [];
            const evaluate = () => {
                const entries = chosen.map((bq, i) => {
                    const mon = ctx.battle.sides[ctx.me].team[bq.teamIdx], hazard = hazardFrac(ctx, mon);
                    const hp = Math.max(1, mon.hp - hazard * mon.maxHp);
                    const projected = Object.assign({}, mon, { hp });
                    return { bq, mon, projected, hazard, slot: req.slots[i] };
                });
                const bySlot = new Map(entries.map((e) => [e.slot, e]));
                const units = [0, 1].map((slot) => {
                    const incoming = bySlot.get(slot), current = ctx.battle.sides[ctx.me].active[slot];
                    const mon = incoming ? incoming.projected : current && !current.fainted ? current : null;
                    return mon ? { mon, evalMon: mon, slot, thr: Object.fromEntries(ctx.foes.map((f) => [f.uid, threat(ctx, f, mon)])), incoming } : null;
                }).filter(Boolean);
                const actions = units.map((u) => u.incoming ? { kind: 'switch', bm: u.mon, u, teamIdx: u.incoming.bq.teamIdx } : null);
                const incomingRisk = forecastIncoming(ctx, units, actions, null, true);
                let value = 0;
                units.forEach((u, i) => {
                    const risk = incomingRisk[i], hp = hpFrac(u.mon);
                    value -= boardValue({ ctx, mon: u.mon, hp: risk.inc * hp, ko: risk.ko });
                    if (u.incoming) {
                        const e = u.incoming, ally = units.find((x) => x !== u);
                        value += 24 * matchup(ctx, u.mon) + 25 * hp;
                        value -= 100 * e.hazard + entryConditionCost(ctx, e.mon);
                        value += entrySwitchValue(ctx, e.mon, null, ally && ally.mon);
                        value += residualScore(ctx, e.mon, Math.max(0, u.mon.hp * (1 - risk.inc)), true);
                    }
                });
                if (entries.length > 1) {
                    const profiles = entries.map((e) => archOf(ctx, e.mon));
                    value += weatherSynergy(profiles) * 0.35 + leadSynergy(profiles, []) * 0.35;
                    // Value complementary pressure from the pair and avoid sharing even unrevealed public-pool weaknesses.
                    ctx.foes.forEach((f) => {
                        const pressure = entries.map((e) => Math.max(0, ...(e.mon.moves || []).filter((mv) => isDamaging(mv.rec)).map((mv) => {
                            const hit = calc(ctx, e.mon, f.def, mv.rec, true); return hit ? hit.mean * accOf(ctx, mv.rec) + 0.65 * hit.ko * accOf(ctx, mv.rec) : 0;
                        })));
                        value += 12 * (Math.max(...pressure) + 0.35 * Math.min(...pressure));
                    });
                    ctx.foes.forEach((f) => {
                        const options = threat(ctx, f, entries[0].mon).options || [];
                        const shared = Math.max(0, ...options.map((o) => {
                            const move = ctx.data.move(o.name); if (!move || !isDamaging(move)) return 0;
                            const type = ctx.pb.moveTypeOf(f.atk, move);
                            return entries.every((e) => eff(ctx, type, ctx.pb.typesOf(e.mon)) >= 2)
                                ? o.hit * Math.min(1, o.frac + 0.65 * o.ko) : 0;
                        }));
                        value -= 18 * shared;
                    });
                }
                const result = entries.map((e) => e.bq.teamIdx);
                if (value > bestValue) { bestValue = value; best = result; }
            };
            const select = (start) => {
                if (chosen.length === req.count) { evaluate(); return; }
                for (let i = start; i <= pool.length - (req.count - chosen.length); i++) {
                    chosen.push(pool[i]); select(i + 1); chosen.pop();
                }
            };
            select(0);
            return best || req.slots.map((_, i) => pool[i] && pool[i].teamIdx);
        }
        for (let k = 0; k < req.count; k++) {
            let best = null, bv = -Infinity;
            pool.forEach((bq) => {
                if (used.has(bq.teamIdx)) return; const bm = ctx.battle.sides[ctx.me].team[bq.teamIdx];
                // During a pivot request the outgoing Pokemon is still active.
                const outgoing = lineup.find((u) => u.slot === req.slots[k]);
                const v = ctx.foes.length ? matchup(ctx, bm) * 42 : 0;
                const hz = hazardFrac(ctx, bm);
                const val = (outgoing ? switchPosition(ctx, lineup, outgoing, bm) - switchMargin(ctx, outgoing, bm) :
                    v + 25 * (bq.hp / bq.maxHp) - 100 * hz - entryConditionCost(ctx, bm) - (hz >= hpFrac(bm) ? 65 : 0) - (bm.status ? 8 : 0) + entrySwitchValue(ctx, bm, null, activeAllies[0] || null) +
                    residualScore(ctx, bm, Math.max(0, bm.hp - hz * bm.maxHp), true)) + 0.001 * (100 - bq.teamIdx);
                if (val > bv) { bv = val; best = bq; }
            });
            used.add(best.teamIdx); out[k] = best.teamIdx;
        }
        return out;
    }

    // ================================================================== team preview
    const chooseSubset = combos;
    function analyseOwn(ctx, mon) {
        const keys = new Set(mon.moves.map((m) => norm(m.name))); const dmg = mon.moves.filter((m) => isDamaging(m.rec));
        const types = new Set(); ALL_TYPES.forEach((t) => { if (dmg.some((m) => eff(ctx, m.rec.type, [t]) >= 2)) types.add(t); });
        const effs = mon.moves.map((m) => info(ctx, m.rec).eff);
        const ab = norm(mon.ability);
        const mf = (mon.item && ctx.data.primalFormeFor && ctx.data.primalFormeFor(mon.baseRec.Name, mon.item))
            || (mon.item ? ctx.data.megaFormeFor(mon.baseRec.Name, mon.item) : null)
            || (ctx.data.moveMegaFormeFor ? ctx.data.moveMegaFormeFor(mon.baseRec.Name, mon.moves) : null);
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
            costar: ab === 'costar', contrary: ab === 'contrary', noguard: ab === 'noguard',
            entrainment: keys.has('entrainment'), ohko: dmg.some((m) => OHKO_MOVES.has(norm(m.name))),
            pranksterTw: ab === 'prankster' && keys.has('tailwind'),
            contraryDrop: keys.has('tickle') || keys.has('faketears') || keys.has('charm'),
            abKey: ab, dmgTypes: new Set(dmg.map((m) => m.rec.type)),
            arch: archOf(ctx, mon), react: dropReactionOf(ctx.data, mon.ability), phys: offenseSplit(evalMon),
            mega: !!mf, prio: dmg.some((m) => (m.rec.priority || 0) > 0 && norm(m.name) !== 'fakeout') };
        o.base = 0.45 * o.off + 0.25 * o.bulk + 0.2 * o.spe;
        o.role = (o.fakeout ? 14 : 0) + (o.tailwind ? 12 : 0) + (o.pranksterTw ? 12 : 0) + (o.tr ? 8 : 0) + (o.tr && o.protect ? 6 : 0) + (o.redirect ? 11 : 0) + (o.hh ? 4 : 0) + (o.speedDrop ? 7 : 0) + (o.intimidate ? 9 : 0) + (o.mega ? 8 : 0) + (o.setup ? 4 : 0) + (o.costar ? 8 : 0) + (o.screens ? 5 : 0) + (o.weather ? 6 : 0) + 24 * o.arch.utilExtra + (o.protect ? 4 : 0) + (o.prio ? 3 : 0);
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
            if (trs > 1) s -= 2 * (trs - 1); // backup setters retain value if the primary setter is denied
        }
        // Score role combinations at the team level. The same move can be useful
        // on multiple members when it gives lead flexibility or a second mode.
        for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) {
            const a = set[i], b = set[j];
            if ((a.fakeout && (b.off >= 100 || b.setup)) || (b.fakeout && (a.off >= 100 || a.setup))) s += 5;
            if ((a.redirect && b.setup) || (b.redirect && a.setup)) s += 9;
            if ((a.tailwind && b.off >= 100) || (b.tailwind && a.off >= 100)) s += 6;
            if ((a.tr && b.spe <= TR_SLOW && b.off >= 85) || (b.tr && a.spe <= TR_SLOW && a.off >= 85)) s += 7;
            if (a.mega && b.mega) s += 2; // alternate Mega options add preview flexibility
            let shared = 0; a.cover.forEach((t) => { if (b.cover.has(t)) shared++; });
            if (shared >= 4) s -= Math.min(5, shared - 3); // penalize excessive overlap, not useful role redundancy
        }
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
        // General ally-trigger, Skill Swap, Costar, Contrary self-drop, No Guard+Entrainment OHKO, Protect+TR combos in Team Preview
        set.forEach((x) => set.forEach((y) => {
            if (x === y) return;
            const react = ABILITY_REACT_ON_HIT[y.abKey];
            if (react && react.perHit && react.types && react.types.some((t) => x.dmgTypes.has(t)) && x.has('beatup')) s += 26;
            if ((x.has('skillswap') || x.has('doodle') || x.abKey === 'neutralizinggas') && ['slowstart', 'truant', 'defeatist'].includes(y.abKey)) s += 26;
            if (x.abKey === 'psychicsurge' && y.expForce) s += 24;
            if ((x.has('storedpower') || x.has('powertrip')) && y.has('coaching')) s += 20;
            if (x.costar && (y.dondozo || y.setup || y.contrary)) s += 22;
            if (x.contraryDrop && y.contrary) s += 26;
            if (x.noguard && x.entrainment && y.ohko) s += 38;
            if (x.tr && y.protect) s += 10;
        }));
        if (set.some((o) => o.pranksterTw)) s += 14;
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
                if (x.pranksterTw && attacker(y)) s += 14;
                if (x.tr && y.protect) s += 14;
                if (x.contraryDrop && y.contrary) s += 26;
                if (x.noguard && x.entrainment && y.ohko) s += 36;
                if (x.dondozo && y.commander) s += 24;
                const react = ABILITY_REACT_ON_HIT[y.abKey];
                if (react && react.perHit && react.types && react.types.some((t) => x.dmgTypes.has(t)) && x.has('beatup')) s += 28;
                if ((x.has('skillswap') || x.has('doodle') || x.abKey === 'neutralizinggas') && ['slowstart', 'truant', 'defeatist'].includes(y.abKey)) s += 28;
                if (x.abKey === 'psychicsurge' && y.expForce) s += 28;
                if ((x.has('storedpower') || x.has('powertrip')) && y.has('coaching')) s += 22;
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
        if (!ctx.previewFoes) ctx.previewFoes = ctx.battle.sides[ctx.foeSide].team.map((m) => {
            const f = { real: m, uid: m.uid, kn: foeInfo(ctx.K, m.uid) };
            f.def = standIn(ctx, f, 'def'); f.atk = standIn(ctx, f, 'atk');
            return f;
        });
        const foes = ctx.previewFoes.map((f) => {
            if (!w) return f;
            const list = (Array.isArray(f.real.speciesRec.Ability) ? f.real.speciesRec.Ability : [f.real.speciesRec.Ability]).filter(Boolean);
            const sw = list.find((a) => SWIM[norm(a)] === w);
            return sw && list.length <= 2 ? { ...f, atk: Object.assign({}, f.atk, { ability: sw }) } : f;
        });
        const mySpe = (o) => speedOf(ctx, o.evalMon) * (w && o.arch.swim === w && SWIM[norm(o.evalMon.ability)] !== w ? 2 : 1);
        const scoreView = (o, f) => {
            let off = 0;
            o.evalMon.moves.forEach((mv) => { if (!isDamaging(mv.rec) || info(ctx, mv.rec).hand.noop) return; const c = calc(ctx, o.evalMon, f.def, mv.rec, true); if (c) off = Math.max(off, (c.mean + 0.2 * c.ko) * accOf(ctx, mv.rec) * (1 - abilityImmunity(f, ctx.pb.moveTypeOf(o.evalMon, mv.rec), o.evalMon))); });
            const first = outspeeds(ctx, mySpe(o), speedOf(ctx, f.atk));
            const incoming = threat(ctx, f, o.evalMon);
            return Math.min(1, off) - 0.85 * Math.min(1, incoming.frac + 0.2 * incoming.ko) + 0.3 * (first - 0.5);
        };
        // Compare balanced, offensive and bulky assumptions for each species.
        // A small downside term keeps a fragile answer from looking reliable.
        const t = own.map((o) => foes.map((f) => {
            const balanced = scoreView(o, { ...f, viewKey: 'balanced' });
            const offense = scoreView(o, { ...f, def: f.atk, viewKey: 'offense' });
            const bulky = scoreView(o, { ...f, atk: f.def, viewKey: 'bulky' });
            return 0.5 * balanced + 0.25 * offense + 0.25 * bulky - 0.1 * (Math.max(balanced, offense, bulky) - Math.min(balanced, offense, bulky));
        }));
        t.foes = foes; return t;
    }
    // Reward coverage by different team members so one answer cannot cover
    // both opposing reserves at once.
    function answerCoverage(table, ours, theirs) {
        if (!ours.length || !theirs.length) return 0;
        const best = theirs.map((j) => Math.max(...ours.map((i) => table[i][j])));
        const independent = best.reduce((a, b) => a + b, 0) / best.length;
        let distinct;
        if (theirs.length === 2 && ours.length >= 2) {
            distinct = -Infinity;
            ours.forEach((a) => ours.forEach((b) => {
                if (a !== b) distinct = Math.max(distinct, (table[a][theirs[0]] + table[b][theirs[1]]) / 2);
            }));
        } else {
            const edges = ours.flatMap((i) => theirs.map((j) => ({ i, j, v: table[i][j] }))).sort((a, b) => b.v - a.v);
            const used = new Set(), covered = new Set(); let sum = 0;
            edges.forEach(({ i, j, v }) => {
                if (!used.has(i) && !covered.has(j)) { used.add(i); covered.add(j); sum += v; }
            });
            distinct = (sum + (theirs.length - covered.size) * -0.5) / theirs.length;
        }
        const weak = best.reduce((a, v) => a + Math.min(0, v), 0) / best.length;
        return 0.45 * independent + 0.55 * distinct + 0.25 * weak;
    }
    function endgameCoverage(table, ours, theirs) {
        if (!ours.length || !theirs.length) return 0;
        if (ours.length < 2 || theirs.length < 2) return answerCoverage(table, ours, theirs);
        const pairs = combos(ours, 2), foePairs = combos(theirs, 2);
        if (!pairs.length || !foePairs.length) return answerCoverage(table, ours, theirs);
        let total = 0;
        foePairs.forEach((foes) => {
            const outcomes = pairs.map((us) => {
                const direct = (table[us[0]][foes[0]] + table[us[1]][foes[1]]) / 2;
                const crossed = (table[us[0]][foes[1]] + table[us[1]][foes[0]]) / 2;
                const best = Math.max(direct, crossed);
                const weakLink = Math.min(table[us[0]][foes[0]], table[us[0]][foes[1]], table[us[1]][foes[0]], table[us[1]][foes[1]]);
                return 0.72 * best + 0.28 * weakLink;
            });
            total += Math.max(...outcomes);
        });
        return total / foePairs.length;
    }
    function leadSpreadRisk(risks, ours, theirs) {
        if (ours.length < 2) return 0;
        return Math.max(0, ...theirs.flatMap((j) => risks[j].map((r) =>
            r.weight * Math.max(0, Math.min(1, (Math.min(...ours.map((i) => r.hits[i])) - 0.25) / 0.65)))));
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
        const ownLeadCache = new Map();
        const matchupLeadCache = new Map();
        const disguiseFit = (z, d) => {
            const key = 'disguiseFit|' + z.mon.uid + '|' + d.mon.uid;
            if (ctx.cache.has(key)) return ctx.cache.get(key);
            const realTypes = ctx.pb.typesOf(z.mon), shownTypes = ctx.pb.typesOf(d.mon);
            const v = table.foes.reduce((sum, f, j) => {
                const stab = ctx.pb.typesOf(f.atk);
                const real = Math.max(0, ...stab.map((t) => Math.min(4, eff(ctx, t, realTypes))));
                const shown = Math.max(0, ...stab.map((t) => Math.min(4, eff(ctx, t, shownTypes))));
                return sum + pB[j] * Math.max(-1, Math.min(1, (shown - real) / 2));
            }, 0) / pSum;
            const entryTell = d.arch.setter || d.intimidate ? 0.2 : 0;
            const apparentPool = d.mon.speciesRec._poolKeys || (d.mon.speciesRec._poolKeys = new Set((d.mon.speciesRec.Moves || []).map(norm)));
            const revealedMoveRisk = z.mon.moves.filter((mv) => !apparentPool.has(norm(mv.name))).length / Math.max(1, z.mon.moves.length);
            const fit = v - entryTell - 0.55 * revealedMoveRisk; ctx.cache.set(key, fit); return fit;
        };
        const disguiseBack = (set, leads) => {
            const z = set.find((o) => norm(o.mon.ability) === 'illusion');
            if (!z) return null;
            const backs = set.filter((o) => !leads.includes(o) && o !== z);
            return backs.sort((a, b) => disguiseFit(z, b) - disguiseFit(z, a))[0] || null;
        };
        // Estimate the same opposing spread attack against both leads. Species
        // learnsets provide possibilities, so discount unrevealed moves.
        const spreadRisks = table.foes.map((f) => {
            const stab = ctx.pb.typesOf(f.atk);
            const names = [...f.kn.moves];
            const guesses = (f.real.speciesRec.Moves || []).map((n) => ctx.data.move(n)).filter((r) =>
                r && isDamaging(r) && r.power >= 75 && ctx.BC.MoveIndex.isSpread(r.name));
            guesses.sort((a, b) => (Number(stab.includes(b.type)) * 100 + b.power) - (Number(stab.includes(a.type)) * 100 + a.power));
            const rs = [...new Set(names.concat(guesses.slice(0, 3).map((r) => r.name)))].map((n) => ctx.data.move(n))
                .filter((r) => r && isDamaging(r) && ctx.BC.MoveIndex.isSpread(r.name));
            return rs.map((r) => ({ weight: f.kn.moves.has(r.name) ? 1 : 0.65,
                hits: all.map((o) => { const c = calc(ctx, f.atk, o.evalMon, r, false); return c ? Math.min(1, c.mean * accOf(ctx, r)) : 0; }) }));
        });
        chooseSubset(all, L).forEach((leads) => {
            const tags = leadPairTags(leads.map((o) => ({ ...o.arch, off: o.off })));
            const disruption = leads.reduce((v, o) => v + (o.arch.disrupt ? 1 : 0), 0);
            ownLeadCache.set(leads.map((o) => idx.get(o)).join(','), {
                tags, score: leadScore(ctx, leads) + (tags.disruption ? 2 * disruption : 0)
            });
        });
        const must = req.must || [];
        chooseSubset(all, k).filter((set) => must.every((t) => set.some((o) => o.mon.teamIdx === t))).forEach((set) => {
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
                    const key = li.join(',') + '|' + pl.leads.join(',');
                    if (!matchupLeadCache.has(key)) {
                        const war = weatherWar(leads.map((o) => ({ prof: o.arch, spe: o.spe })), pl.leads.map((j) => ({ prof: infos[j].prof, spe: infos[j].spe })), !!ctx.battle.field.trickRoom);
                        const Tw = tabFor(war.w);
                        const hitTheirs = pl.leads.reduce((x, j) => x + Math.max(...li.map((i) => Tw[i][j])), 0);
                        const hitMine = li.reduce((x, i) => x + Math.max(...pl.leads.map((j) => Tw[i][j])), 0);
                        const ent = entryOf(pl.leads.map((j) => infos[j].prof));
                        const drop = ent ? ent.p * leads.reduce((x, o) => x + dropOutcome(o.react, o.phys, ent.map), 0) : 0;
                        const spreadRisk = leadSpreadRisk(spreadRisks, li, pl.leads);
                        const guard = leads.some((o) => o.has('wideguard')) ? 0.35 : 1;
                        const theirTags = leadPairTags(pl.leads.map((j) => ({ ...infos[j].prof, off: infos[j].off })));
                        const ourTags = ownLeadCache.get(li.join(',')).tags;
                        const answers = leads.reduce((n, o) => n + (o.fakeout ? 1 : 0) + (o.arch.disrupt ? 0.5 : 0) + (o.redirect ? 0.35 : 0), 0);
                        const tactical = 0.02 * ourTags.bonus - 0.02 * theirTags.bonus + 0.25 * answers; // a tiebreaker next to the matchup terms (sd ~0.4); own-lead roles are already in leadScore
                        matchupLeadCache.set(key, 0.6 * hitTheirs + 0.4 * hitMine + 1.5 * drop - 0.45 * spreadRisk * guard + tactical);
                    }
                    const backs = pl.bring.filter((j) => !pl.leads.includes(j));
                    const myBack = si.filter((i) => !li.includes(i));
                    const back = 0.25 * answerCoverage(table, si, backs) +
                        0.3 * answerCoverage(table, myBack.length ? myBack : si, pl.bring) +
                        0.45 * (L < 2 ? answerCoverage : endgameCoverage)(table, myBack.length ? myBack : si, backs); // Singles has no 2v2 endgame
                    counter += pl.w * (matchupLeadCache.get(key) + 0.65 * back);
                });
                const z = set.find((o) => norm(o.mon.ability) === 'illusion'), decoy = disguiseBack(set, leads);
                const disguise = z && decoy ? 14 * disguiseFit(z, decoy) : 0;
                const bringV = bring + room;
                const leadV = PW.lead * ownLeadCache.get(li.join(',')).score + PW.counter * counter + PW.lsyn * leadSynergy(lp, bp) + disguise;
                options.push({ set, leads, bringV, leadV, v: bringV + leadV });
            });
        });
        options.sort((a, b) => b.v - a.v);
        const sample = (candidates, score, temperature, range, explore) => {
            const top = Math.max(...candidates.map(score)), near = candidates.filter((o) => score(o) >= top - range);
            if (near.length > 1 && ctx.rand(1000) < explore * 1000) return near[ctx.rand(near.length)];
            const weights = near.map((o) => Math.exp((score(o) - top) / temperature));
            let roll = ctx.rand(1000000) / 1000000 * weights.reduce((x, y) => x + y, 0);
            for (let i = 0; i < near.length; i++) { roll -= weights[i]; if (roll < 0) return near[i]; }
            return near[0];
        };
        const setGroups = new Map();
        options.forEach((o) => { const key = o.set.map((x) => idx.get(x)).sort((a, b) => a - b).join(','); if (!setGroups.has(key)) setGroups.set(key, []); setGroups.get(key).push(o); });
        const sets = [...setGroups.values()].map((group) => ({ group, value: Math.max(...group.map((o) => o.v)) }));
        const pickedSet = sample(sets, (x) => x.value, 18, 54, 0.08);
        // Within a good bring, sample tactically sound lead pairs instead of letting
        // the large matchup-table scale lock the same pair on every preview.
        const pick = sample(pickedSet.group, (o) => o.leadV, 12, 36, 0.22);
        const byPower = (p, q) => (q.base + q.role) - (p.base + p.role);
        const toOrder = (o) => {
            const decoy = disguiseBack(o.set, o.leads);
            const back = o.set.filter((x) => !o.leads.includes(x) && x !== decoy).sort(byPower);
            return o.leads.slice().sort(byPower).concat(back, decoy ? [decoy] : []).map((x) => x.mon.teamIdx);
        };
        if (ctx.opts && Array.isArray(ctx.opts.collect)) {
            options.slice(0, 12).forEach((o) => ctx.opts.collect.push({ order: toOrder(o), v: o.v, leads: o.leads.map((x) => x.mon.teamIdx) }));
        }
        return toOrder(pick);
    }

    // ================================================================== legality net
    /** Validates a choice against the request and repairs anything illegal, so the AI can never be rejected. */
    function sanitize(req, choice, ctx) {
        if (req.type === 'preview') {
            const must = req.must || [];
            const ok = Array.isArray(choice) && choice.length === req.bring && new Set(choice).size === choice.length && choice.every((i) => req.team.some((t) => t.teamIdx === i)) && must.every((i) => choice.includes(i));
            if (ok) return choice;
            const rest = req.team.map((t) => t.teamIdx); const filled = (Array.isArray(choice) ? choice.filter((i, p) => rest.includes(i) && choice.indexOf(i) === p) : []).concat(rest).filter((i, p, a) => a.indexOf(i) === p);
            const keep = filled.filter((i) => !must.includes(i)).slice(0, Math.max(0, req.bring - must.length));
            return filled.filter((i) => must.includes(i) || keep.includes(i)).slice(0, req.bring);
        }
        if (req.type === 'switch') {
            const valid = new Set(req.bench.map((b) => b.teamIdx)); const out = req.slots.map(() => null); const used = new Set(); let n = 0;
            (Array.isArray(choice) ? choice : []).forEach((c, i) => { if (c != null && valid.has(c) && !used.has(c) && n < req.count && i < out.length) { out[i] = c; used.add(c); n++; } });
            req.bench.forEach((b) => { if (n >= req.count || used.has(b.teamIdx)) return; const i = out.findIndex((x, ix) => x == null && ix < req.slots.length); if (i >= 0) { out[i] = b.teamIdx; used.add(b.teamIdx); n++; } });
            return out;
        }
        const benchIds = new Set(req.bench.map((b) => b.teamIdx)); const used = new Set(); let megas = 0, teras = 0, dmaxes = 0;
        return req.active.map((a, i) => {
            if (!a) return null; if (a.forced) return { kind: 'forced' };
            const d = Array.isArray(choice) ? choice[i] : null;
            if (d && d.kind === 'switch' && a.canSwitch && benchIds.has(d.teamIdx) && !used.has(d.teamIdx)) { used.add(d.teamIdx); return { kind: 'switch', teamIdx: d.teamIdx }; }
            let mq = d && d.kind === 'move' ? (d.moveIndex === -1 ? a.struggle : a.moves[d.moveIndex]) : null;
            if (!mq || mq.disabledReason) mq = a.moves.find((m) => !m.disabledReason) || a.struggle;
            const out = { kind: 'move', moveIndex: mq.index === undefined ? -1 : mq.index, target: null, mega: false, tera: false, dynamax: false };
            if (mq.needsTarget && mq.targets.length) { const want = d && d.target; out.target = mq.targets.find((t) => want && t.side === want.side && t.slot === want.slot) || mq.targets.find((t) => t.side === 1 - req.side) || mq.targets[0]; }
            if (d && d.mega && a.canMega && megas < 1) { out.mega = true; megas++; }
            else if (d && d.tera && a.canTera && teras < 1) { out.tera = true; teras++; }
            else if (d && d.dynamax && a.canDynamax && dmaxes < 1) { out.dynamax = true; dmaxes++; }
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
            if (req.type === 'preview') {
                const ids = req.team.map((t) => t.teamIdx);
                for (let i = ids.length - 1; i > 0; i--) { const j = rand(i + 1); const tmp = ids[i]; ids[i] = ids[j]; ids[j] = tmp; }
                return sanitize(req, ids.slice(0, req.bring), null);
            }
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
                        return { kind: 'move', moveIndex: c.moveIndex, target: c.target || null, mega: !!(bSlot.kind === 'move' && bSlot.moveIndex === c.moveIndex && bSlot.mega), tera: !!(bSlot.kind === 'move' && bSlot.moveIndex === c.moveIndex && bSlot.tera), dynamax: !!(bSlot.kind === 'move' && bSlot.moveIndex === c.moveIndex && bSlot.dynamax) };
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
    const HeuristicAI = { choose, previewWith, moveScores, analyze, setUsageModel, name: 'Heuristic AI', debug: false, flags: FLAGS, FLAG_DEFAULTS, withFlags, setFlags, Tactics: { pruneCandidates, retargetedThreat, forecastIncoming, damageDistribution, addDamage, damageSummary, boardValue, switchMargin, hazardFrac, entryConditionCost, positionValue, comboIndices, leadPairTags, answerCoverage, endgameCoverage, leadSpreadRisk, weatherSwitchPenalty, priorityPressure, sacrificeBonus, nextHitRisk, residualOutcome }, Archetype: { entryOf, entryDropOf, dropReactionOf, dropOutcome, offenseSplit, profileOf, speciesProfile, formAbility, foePlans, weatherWar, weatherSynergy, leadSynergy, WX_NAMES, SWIM, SETTER_ABILITY } };
    return HeuristicAI;
});
