/**
 * Team Report — the Team Analysis section (Champions Guide).
 *
 * One engine-driven report with focused sub-views instead of prose:
 *   Overview · Leads · Speed · Damage · Threats · Roster
 *
 * Facts come from the battle engine (BattleCalc: Speed, bulk, damage rolls, KO chance).
 * Rules assumed (Champions): Mega Evolution yes, Terastallization no; one Mega per side
 * per battle; Doubles = bring 4 of 6 with 2 leads, Singles = bring 3 of 6.
 *
 * Pure analysis (TeamReport.analyze) is separate from rendering (TeamReport.renderHtml)
 * so both can be tested in Node.
 */
(function (global) {
    'use strict';

    const TR = {};

    /** Rule switches. Champions has no Terastallization. */
    TR.rules = { tera: false };

    /** Level-50 Speed stats: <= slow is Trick Room territory, >= fast outspeeds most unboosted mons. */
    const TIER = { slow: 80, fast: 135, attacker: 110 };

    const TAB_LIST = [
        { id: 'overview', label: 'Overview' },
        { id: 'leads', label: 'Leads' },
        { id: 'speed', label: 'Speed' },
        { id: 'damage', label: 'Damage' },
        { id: 'threats', label: 'Threats' },
        { id: 'roster', label: 'Roster' }
    ];

    const state = { tab: 'overview', speedMode: 'normal' };
    TR.state = state;

    /* ------------------------------------------------------------------ */
    /* helpers                                                             */
    /* ------------------------------------------------------------------ */

    const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const esc = s => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    function label(name) {
        if (typeof MegaSprites !== 'undefined' && MegaSprites.formatPokemonName) {
            try { return MegaSprites.formatPokemonName(name); } catch (e) { /* fall through */ }
        }
        return String(name || '');
    }

    function typeIcon(type) {
        const t = String(type || 'normal').toLowerCase();
        if (typeof typeIconSrc === 'function') return typeIconSrc(t);
        return `../assets/type-icons/${t}_type.png`;
    }

    function spriteUrl(p) {
        try {
            if (typeof BuildNarrative !== 'undefined' && BuildNarrative.getStrategySpriteUrl) return BuildNarrative.getStrategySpriteUrl(p);
            if (typeof getSpriteUrl === 'function') return getSpriteUrl(p);
        } catch (e) { /* ignore */ }
        const slug = String(p?.species || '').toLowerCase().replace(/\./g, '').replace(/[^a-z0-9-]+/g, '-');
        return `https://play.pokemonshowdown.com/sprites/ani/${slug}.gif`;
    }

    function listNames(mons, max) {
        const names = mons.map(m => m.label);
        if (!max || names.length <= max) return names.join(', ');
        return `${names.slice(0, max).join(', ')} +${names.length - max}`;
    }

    function joinAnd(list) {
        const l = list.filter(Boolean);
        if (l.length <= 1) return l.join('');
        if (l.length === 2) return `${l[0]} and ${l[1]}`;
        return `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
    }

    /** Split n cards into balanced rows (never a lone orphan): 5 -> 3+2, 7 (max 4) -> 4+3. */
    function rowSizes(n, max) {
        if (n <= 0) return [];
        const rows = Math.ceil(n / max);
        const base = Math.floor(n / rows);
        const extra = n % rows;
        const sizes = [];
        for (let r = 0; r < rows; r++) sizes.push(base + (r < extra ? 1 : 0));
        return sizes;
    }

    function grid(items, max) {
        const sizes = rowSizes(items.length, max || 3);
        let i = 0;
        return sizes.map(sz => {
            const slice = items.slice(i, i + sz);
            i += sz;
            return `<div class="tr-row${sz % 2 ? ' tr-odd' : ''}" style="--n:${sz}">${slice.join('')}</div>`;
        }).join('');
    }

    function moveRef(name) {
        const k = norm(name);
        if (typeof movesMap !== 'undefined' && movesMap && movesMap[k]) return movesMap[k];
        if (typeof allMoves !== 'undefined') return allMoves.find(m => norm(m.name) === k) || null;
        return null;
    }

    function isSpreadMove(name, ref) {
        try {
            if (typeof BattleCalc !== 'undefined' && BattleCalc.MoveIndex && BattleCalc.MoveIndex.isSpread) {
                if (BattleCalc.MoveIndex.isSpread(name)) return true;
            }
        } catch (e) { /* fall back to tags */ }
        return (ref?.tags || []).some(t => /all (opponents|pokemon)/i.test(t));
    }

    function eff(atk, defTypes) {
        if (typeof getEffectiveness === 'function') return getEffectiveness(atk, defTypes);
        return 1;
    }

    function allTypeNames() {
        return (typeof TYPE_CHART !== 'undefined') ? Object.keys(TYPE_CHART).filter(t => t !== 'Stellar') : [];
    }

    function findBaseDb(p) {
        if (typeof allPokemon === 'undefined') return null;
        const key = norm(p.species);
        return allPokemon.find(x => norm(x.Name) === key) || null;
    }

    function calcSpeed(slot, db, format) {
        if (!db) return null;
        try {
            if (typeof buildCalcStateFromSlot === 'function' && typeof getEffectiveSpeed === 'function' && typeof getDefaultField === 'function') {
                const movesDb = (typeof allMoves !== 'undefined') ? allMoves : [];
                const st = buildCalcStateFromSlot(slot, 1, db, movesDb);
                return getEffectiveSpeed(st, getDefaultField(format));
            }
        } catch (e) { /* fall through */ }
        if (typeof calculateStat === 'function') {
            return calculateStat(db.Speed || 0, slot.ivs?.spe, slot.evs?.spe, slot.level, slot.nature, 'spe');
        }
        return parseInt(db.Speed, 10) || 0;
    }

    function calcStats(slot, db) {
        try {
            if (typeof buildCalcStateFromSlot === 'function') {
                const movesDb = (typeof allMoves !== 'undefined') ? allMoves : [];
                return buildCalcStateFromSlot(slot, 2, db, movesDb).stats;
            }
        } catch (e) { /* fall through */ }
        return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    }

    /* ------------------------------------------------------------------ */
    /* per-Pokémon facts                                                   */
    /* ------------------------------------------------------------------ */

    const KEY = {
        fakeout: ['fakeout'],
        tailwind: ['tailwind'],
        trickroom: ['trickroom'],
        redirect: ['followme', 'ragepowder'],
        helpinghand: ['helpinghand'],
        speeddrop: ['icywind', 'electroweb', 'glaciate', 'lowsweep', 'stringshot', 'toxicthread'],
        protect: ['protect', 'detect', 'spikyshield', 'kingsshield', 'banefulbunker', 'silktrap', 'burningbulwark', 'obstruct'],
        wideguard: ['wideguard'],
        quickguard: ['quickguard'],
        screens: ['reflect', 'lightscreen', 'auroraveil'],
        pivot: ['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport', 'shedtail'],
        sleep: ['spore', 'sleeppowder', 'hypnosis', 'yawn', 'darkvoid'],
        taunt: ['taunt', 'encore'],
        burn: ['willowisp'],
        hazards: ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'],
        removal: ['rapidspin', 'defog', 'mortalspin', 'tidyup', 'courtchange'],
        setup: ['swordsdance', 'calmmind', 'nastyplot', 'dragondance', 'quiverdance', 'bulkup', 'shellsmash', 'bellydrum', 'coil', 'irondefense', 'agility', 'tidyup']
    };

    const TAG_LABEL = {
        fakeout: 'Fake Out', tailwind: 'Tailwind', trickroom: 'Trick Room', redirect: 'Redirect',
        helpinghand: 'Helping Hand', speeddrop: 'Speed drop', wideguard: 'Wide Guard', quickguard: 'Quick Guard',
        screens: 'Screens', pivot: 'Pivot', sleep: 'Sleep', taunt: 'Taunt/Encore', burn: 'Burn',
        hazards: 'Hazards', removal: 'Hazard removal', setup: 'Setup', intimidate: 'Intimidate'
    };

    const WEATHER = {
        rain: { abilities: ['drizzle', 'primordialsea'], moves: ['raindance'], abuse: ['swiftswim'], type: 'Water', name: 'Rain' },
        sun: { abilities: ['drought', 'desolateland', 'orichalcumpulse'], moves: ['sunnyday'], abuse: ['chlorophyll', 'solarpower', 'protosynthesis', 'flowergift'], type: 'Fire', name: 'Sun' },
        sand: { abilities: ['sandstream', 'sandspit'], moves: ['sandstorm'], abuse: ['sandrush', 'sandforce'], type: null, name: 'Sand' },
        snow: { abilities: ['snowwarning'], moves: ['snowscape', 'chillyreception'], abuse: ['slushrush', 'icebody'], type: 'Ice', name: 'Snow' }
    };

    function buildMon(p, i, format) {
        const eff0 = (typeof getMonDb === 'function') ? getMonDb(p) : null;
        const base = findBaseDb(p);
        const db = eff0 || base;
        const isMega = !!db && /-Mega/i.test(db.Name || '');
        let abilityList = [];
        try { abilityList = (typeof getPokemonAbilities === 'function' && db) ? getPokemonAbilities(db) : []; } catch (e) { /* ignore */ }
        const ability = isMega ? (abilityList[0] || '') : (p.ability || abilityList[0] || '');
        const types = [db?.Type_1, db?.Type_2].filter(t => t && t !== 'None');
        const stats = calcStats(p, db);
        const speed = calcSpeed(p, db, format);
        const preMegaSpeed = isMega && base && base !== db ? calcSpeed(p, base, format) : null;

        const plainMon = { ...p, tera: '' };
        const moves = (p.moves || []).filter(Boolean).map(name => {
            const ref = moveRef(name);
            const category = String(ref?.damage_class || ref?.category || '').toLowerCase();
            const power = ref?.power || 0;
            let type = ref?.type || null;
            try { if (typeof resolveMoveType === 'function') type = resolveMoveType(name, plainMon) || type; } catch (e) { /* keep */ }
            return {
                name, key: norm(name), ref, category, power, type,
                damaging: power > 0 && category !== 'status',
                spread: isSpreadMove(name, ref),
                hitsAlly: (ref?.tags || []).some(t => /all pokemon/i.test(t)),
                priority: ref?.priority || 0,
                stab: !!type && types.some(t => String(t).toLowerCase() === String(type).toLowerCase())
            };
        });
        const keys = new Set(moves.map(m => m.key));
        const abKey = norm(ability);

        const tools = {};
        Object.keys(KEY).forEach(k => { tools[k] = KEY[k].some(x => keys.has(x)); });
        tools.intimidate = abKey === 'intimidate';
        tools.spread = moves.some(m => m.damaging && m.spread);
        tools.priority = moves.some(m => m.damaging && m.priority > 0);

        let weather = null;
        Object.keys(WEATHER).forEach(w => {
            const W = WEATHER[w];
            if (W.abilities.includes(abKey) || W.moves.some(m => keys.has(m))) weather = weather || { kind: w, name: W.name };
        });
        let weatherAbuse = null;
        Object.keys(WEATHER).forEach(w => {
            const W = WEATHER[w];
            if (W.abuse.includes(abKey) || (W.type && moves.some(m => m.damaging && m.type === W.type && m.power >= 70))) weatherAbuse = weatherAbuse || w;
        });

        let roles = ['Generalist'];
        try { if (typeof detectRole === 'function' && db) roles = detectRole(p, db); } catch (e) { /* keep default */ }

        const offense = Math.max(stats.atk || 0, stats.spa || 0);
        const physical = (stats.atk || 0) >= (stats.spa || 0);
        const best = moves.filter(m => m.damaging).sort((a, b) => (b.stab - a.stab) || (b.power - a.power))[0] || null;

        const tags = Object.keys(TAG_LABEL).filter(k => tools[k] && k !== 'protect' && k !== 'spread' && k !== 'priority')
            .map(k => TAG_LABEL[k]);
        if (weather) tags.unshift(weather.name);

        return {
            i, p, db, base, species: p.species, label: label(p.species),
            isMega, megaName: isMega ? (db.Name || '') : null,
            item: p.item && norm(p.item) !== 'none' ? p.item : '',
            ability, types, stats, speed: speed || 0, preMegaSpeed,
            moves, tools, weather, weatherAbuse, roles, offense, physical, best,
            tags, teraSet: !!(p.tera && !['', 'normal'].includes(String(p.tera).toLowerCase())),
            legal: (typeof checkSlotChampionsEligible === 'function') ? checkSlotChampionsEligible(p) : { eligible: true, reasons: [] }
        };
    }

    /* ------------------------------------------------------------------ */
    /* team analysis                                                       */
    /* ------------------------------------------------------------------ */

    function who(mons, pred) { return mons.filter(pred); }

    function typeStack(mons) {
        const rows = [];
        allTypeNames().forEach(atk => {
            const weak = [], resist = [];
            mons.forEach(m => {
                const e = eff(atk, m.types);
                if (e > 1) weak.push(m);
                else if (e < 1) resist.push(m);
            });
            rows.push({ type: atk, weak, resist });
        });
        return rows;
    }

    function coverageHoles(mons) {
        const holes = [];
        allTypeNames().forEach(def => {
            const hit = mons.some(m => m.moves.some(mv => mv.damaging && mv.type && eff(mv.type, [def]) > 1));
            if (!hit) holes.push(def);
        });
        return holes;
    }

    function detectWeather(mons) {
        const setters = mons.filter(m => m.weather);
        if (!setters.length) return null;
        const kind = setters[0].weather.kind;
        const abusers = mons.filter(m => m.weatherAbuse === kind && !setters.includes(m));
        return { kind, name: WEATHER[kind].name, setters, abusers };
    }

    function analyzeModes(mons, format) {
        const tw = who(mons, m => m.tools.tailwind);
        const tr = who(mons, m => m.tools.trickroom);
        const attackers = m => m.offense >= TIER.attacker;
        const fastMode = who(mons, m => attackers(m) && m.speed > TIER.slow && !tw.includes(m));
        const slowMode = who(mons, m => attackers(m) && m.speed <= TIER.slow);
        const twState = !tw.length ? 'none' : fastMode.length >= 2 ? 'viable' : fastMode.length === 1 ? 'thin' : 'empty';
        const trState = !tr.length ? 'none' : slowMode.length >= 2 ? 'viable' : slowMode.length === 1 ? 'thin' : 'empty';
        const both = twState !== 'none' && trState !== 'none';
        const answersRoom = mons.filter(m => m.tools.trickroom || m.tools.taunt || m.tools.fakeout);
        const aboveSlow = mons.filter(m => m.speed > TIER.slow);
        return {
            tw, tr, fastMode, slowMode, twState, trState, both, answersRoom,
            aboveSlow,
            roomRisk: format === 'Doubles' && aboveSlow.length >= Math.max(4, mons.length - 1) && !answersRoom.length,
            speedDrop: who(mons, m => m.tools.speeddrop)
        };
    }

    function sharedWeak(a, b) {
        const out = [];
        allTypeNames().forEach(t => {
            const ea = eff(t, a.types), eb = eff(t, b.types);
            if (ea > 1 && eb > 1) out.push(t);
        });
        return out;
    }

    function otherOf(pair, m) { return pair[0] === m ? pair[1] : pair[0]; }

    /** Best attack to click next to `partner`: skips moves that hit allies unless the partner resists or is immune. */
    function bestAttackName(m, partner) {
        const safe = x => !partner || !x.hitsAlly || eff(x.type, partner.types) <= 0.5;
        const pick = m.moves.filter(x => x.damaging && safe(x)).sort((a, b) => (b.stab - a.stab) || (b.power - a.power))[0];
        if (pick) return pick.name;
        return m.best ? m.best.name : (m.moves[0] ? m.moves[0].name : 'attack');
    }

    function leadMode(pair, weather) {
        const has = k => pair.some(m => m.tools[k]);
        const tw = pair.find(m => m.tools.tailwind);
        const trm = pair.find(m => m.tools.trickroom);
        if (tw && trm) return 'Tailwind + Trick Room (conflict)';
        if (has('fakeout') && tw) return 'Fake Out → Tailwind';
        if (has('fakeout') && trm) return 'Fake Out → Trick Room';
        if (tw) return 'Tailwind';
        if (trm) return 'Trick Room';
        if (weather && pair.some(m => m.weather && m.weather.kind === weather.kind) && pair.some(m => m.weatherAbuse === weather.kind)) return `${weather.name} engine`;
        if (has('redirect') && pair.some(m => m.offense >= TIER.attacker && !m.tools.redirect)) return 'Redirect + attacker';
        if (has('fakeout')) return 'Fake Out tempo';
        if (has('intimidate')) return 'Intimidate pressure';
        return 'Raw offense';
    }

    function scorePair(a, b, ctx) {
        const pair = [a, b];
        const has = k => pair.some(m => m.tools[k]);
        let s = 0;
        const tw = pair.find(m => m.tools.tailwind);
        const trm = pair.find(m => m.tools.trickroom);
        if (has('fakeout')) s += 26;
        if (has('redirect') && pair.some(m => m.offense >= TIER.attacker && !m.tools.redirect)) s += 22;
        if (tw && trm) s -= 45;
        if (tw && !trm) {
            s += 20;
            const partner = otherOf(pair, tw);
            if (partner.speed <= TIER.slow) s -= 18;
            else if (partner.offense >= TIER.attacker) s += 8;
        }
        if (trm && !tw) {
            s += 14;
            const partner = otherOf(pair, trm);
            const cover = partner.tools.fakeout || partner.tools.redirect;
            if (partner.speed <= TIER.slow && partner.offense >= TIER.attacker) s += 16;
            else if (partner.speed > TIER.slow && !cover) s -= 14;
            if (cover) s += 8;
        }
        if (!tw && !trm && pair.every(m => m.speed <= TIER.slow) && !ctx.modes.tr.length) s -= 20;
        if (has('intimidate')) s += 10;
        if (has('speeddrop')) s += 6;
        if (has('helpinghand') && pair.some(m => m.offense >= TIER.attacker)) s += 6;
        s += Math.min(12, pair.filter(m => m.tools.spread).length * 6);
        if (ctx.weather && pair.some(m => m.weather && m.weather.kind === ctx.weather.kind) && pair.some(m => m.weatherAbuse === ctx.weather.kind)) s += 20;
        if (pair.some(m => m.isMega)) s += 8;
        const shared = sharedWeak(a, b);
        s -= shared.length * 8;
        pair.forEach(m => {
            if (m.tools.setup && !has('redirect') && !has('fakeout')) s -= 10;
        });
        return { pair, score: s, shared, mode: leadMode(pair, ctx.weather) };
    }

    function leadPlan(pair, ctx) {
        const [a, b] = pair;
        const tw = pair.find(m => m.tools.tailwind);
        const trm = pair.find(m => m.tools.trickroom);
        const fo = pair.find(m => m.tools.fakeout);
        const rd = pair.find(m => m.tools.redirect);
        const act = (m) => {
            if (tw === m) return `${m.label} Tailwind`;
            if (trm === m) return `${m.label} Trick Room`;
            if (fo === m) return `${m.label} Fake Out`;
            if (rd === m) return `${m.label} ${m.moves.find(x => KEY.redirect.includes(x.key)).name}`;
            return `${m.label} ${bestAttackName(m, otherOf(pair, m))}`;
        };
        const parts = [`T1: ${act(a)} + ${act(b)}`];
        if (tw && !trm) parts.push('attack T2–T4 at ×2 Speed');
        else if (trm && !tw) parts.push('attack T2–T5; setter moves last on T1');
        else if (rd) { const att = otherOf(pair, rd); parts.push(`${att.label} attacks behind redirection`); }
        const mega = pair.find(m => m.isMega);
        if (mega) parts.push(`Mega ${mega.label} before moves`);
        return parts.join(' · ');
    }

    function pickBacks(lead, mons, ctx) {
        const rest = mons.filter(m => !lead.pair.includes(m));
        const leadHasMega = lead.pair.some(m => m.isMega);
        const leadWeak = new Set();
        lead.pair.forEach(m => allTypeNames().forEach(t => { if (eff(t, m.types) > 1) leadWeak.add(t); }));
        const single = (m) => {
            let s = 0;
            leadWeak.forEach(t => { if (eff(t, m.types) < 1) s += 5; });
            s += Math.min(14, m.offense / 12);
            if (m.isMega) s += leadHasMega ? -40 : 12;
            const conflict = /conflict/.test(lead.mode);
            if (/Trick Room/.test(lead.mode) && !conflict && m.speed <= TIER.slow && m.offense >= TIER.attacker) s += 10;
            if (/Tailwind/.test(lead.mode) && !conflict && m.speed > TIER.slow && m.offense >= TIER.attacker) s += 10;
            if (m.tools.tailwind || m.tools.trickroom) s += 4;
            return s;
        };
        const scored = rest.map(m => ({ m, s: single(m) })).sort((x, y) => y.s - x.s);
        return scored.slice(0, 2).map(x => x.m);
    }

    function analyzeLeads(mons, format, ctx) {
        if (mons.length < 2) return { kind: 'none', options: [] };
        if (format === 'Doubles') {
            const pairs = [];
            for (let i = 0; i < mons.length; i++) for (let j = i + 1; j < mons.length; j++) pairs.push(scorePair(mons[i], mons[j], ctx));
            pairs.sort((x, y) => y.score - x.score);
            const picked = [];
            for (const pr of pairs) {
                if (picked.length >= 4) break;
                const dup = picked.some(q => q.pair.every(m => pr.pair.includes(m)));
                if (!dup) picked.push(pr);
            }
            picked.forEach(pr => {
                pr.plan = leadPlan(pr.pair, ctx);
                pr.backs = pickBacks(pr, mons, ctx);
            });
            return { kind: 'pairs', options: picked };
        }
        const singles = mons.map(m => {
            let s = 0;
            if (m.tools.hazards) s += 24;
            if (m.tools.pivot) s += 14;
            if (m.tools.sleep || m.tools.burn) s += 8;
            if (m.tools.setup) s -= 14;
            if (m.speed >= TIER.fast) s += 8;
            s += Math.min(12, m.offense / 14);
            if (m.isMega) s += 6;
            return { m, s };
        }).sort((x, y) => y.s - x.s).slice(0, 3);
        const options = singles.map(({ m, s }) => {
            const hazard = m.moves.find(x => KEY.hazards.includes(x.key));
            const pivot = m.moves.find(x => KEY.pivot.includes(x.key));
            const weakTo = allTypeNames().filter(t => eff(t, m.types) > 1);
            const switchIn = mons.filter(o => o !== m)
                .map(o => ({ o, n: weakTo.filter(t => eff(t, o.types) < 1).length }))
                .sort((x, y) => y.n - x.n)[0];
            return {
                pair: [m], score: s,
                mode: hazard ? `Hazards (${hazard.name})` : pivot ? `Pivot (${pivot.name})` : m.speed >= TIER.fast ? 'Fast pressure' : 'Bulky opener',
                plan: `Opens ${bestAttackName(m)}${hazard ? ` after ${hazard.name}` : ''}`,
                backs: switchIn ? [switchIn.o] : [],
                shared: []
            };
        });
        return { kind: 'singles', options };
    }

    function analyzeTeam(activeMons, format) {
        const fmt = format === 'Doubles' ? 'Doubles' : 'Singles';
        const mons = (activeMons || []).filter(p => p && p.species).map((p, i) => buildMon(p, i, fmt));
        const rep = { format: fmt, mons, size: mons.length, bring: fmt === 'Doubles' ? 4 : 3 };
        if (!mons.length) return rep;

        const stack = typeStack(mons);
        const modes = analyzeModes(mons, fmt);
        const weather = detectWeather(mons);
        const megas = mons.filter(m => m.isMega);
        const tool = k => mons.filter(m => m.tools[k]);

        const dmgMoves = mons.flatMap(m => m.moves.filter(x => x.damaging));
        const phys = dmgMoves.filter(x => x.category === 'physical').length;
        const spec = dmgMoves.filter(x => x.category === 'special').length;

        Object.assign(rep, {
            stack, modes, weather, megas,
            holes: coverageHoles(mons),
            tool,
            phys, spec,
            spreadUsers: tool('spread'),
            priorityUsers: tool('priority'),
            fastest: mons.slice().sort((a, b) => b.speed - a.speed)[0]
        });
        const ctx = { modes, weather };
        rep.leads = analyzeLeads(mons, fmt, ctx);
        rep.flags = buildFlags(rep);
        rep.winCons = buildWinCons(rep);
        rep.gaps = buildGaps(rep);
        rep.archetype = buildArchetype(rep);
        return rep;
    }

    /* ---- rule flags -------------------------------------------------- */

    function buildFlags(rep) {
        const flags = [];
        const { mons, megas } = rep;
        if (megas.length >= 2) {
            flags.push({ tone: 'warn', text: `${joinAnd(megas.map(m => m.label))} ${megas.length === 2 ? 'both' : 'all'} hold Mega Stones — only one can Mega Evolve per battle, so the rest play as their base forme with a dead item.` });
        }
        const teraMons = mons.filter(m => m.teraSet);
        if (teraMons.length) {
            if (!TR.rules.tera) {
                flags.push({ tone: 'warn', text: `Tera Type set on ${joinAnd(teraMons.map(m => m.label))} — ignored. Champions has no Terastallization.` });
            } else {
                const clash = teraMons.filter(m => m.isMega);
                if (clash.length) flags.push({ tone: 'warn', text: `${joinAnd(clash.map(m => m.label))} has a Mega Stone and a Tera Type — one Pokémon can't do both.` });
                if (teraMons.length > 1) flags.push({ tone: 'info', text: `One Terastallization per battle: ${teraMons.length} Tera Types are set, only one can be used.` });
            }
        }
        const items = {};
        mons.forEach(m => { if (m.item) (items[norm(m.item)] = items[norm(m.item)] || []).push(m); });
        Object.values(items).filter(l => l.length > 1).forEach(l => {
            flags.push({ tone: 'warn', text: `Item clause: ${joinAnd(l.map(m => m.label))} all hold ${l[0].item}.` });
        });
        const species = {};
        mons.forEach(m => { (species[norm(m.base?.Name || m.species).replace(/mega[xyz]?$/, '')] = species[norm(m.base?.Name || m.species).replace(/mega[xyz]?$/, '')] || []).push(m); });
        Object.values(species).filter(l => l.length > 1).forEach(l => {
            flags.push({ tone: 'warn', text: `Species clause: ${joinAnd(l.map(m => m.label))} are the same Pokémon.` });
        });
        const illegal = mons.filter(m => !m.legal.eligible);
        if (illegal.length) {
            flags.push({ tone: 'bad', text: `Not Champions-legal: ${illegal.map(m => `${m.label} (${m.legal.reasons[0]})`).join('; ')}.` });
        }
        return flags;
    }

    /* ---- win conditions ---------------------------------------------- */

    function buildWinCons(rep) {
        const out = [];
        const { modes, mons, weather, megas, format } = rep;
        if (format === 'Doubles') {
            if (modes.twState === 'viable' || modes.twState === 'thin') {
                out.push({
                    title: 'Tailwind offense',
                    who: [...modes.tw, ...modes.fastMode],
                    note: modes.twState === 'viable'
                        ? `${modes.fastMode.length} attackers above ${TIER.slow} Speed; ${modes.tw.map(m => m.label).join('/')} gives T2–T4 at ×2`
                        : `only ${modes.fastMode[0].label} profits — thin, needs a second fast attacker`,
                    weak: modes.twState === 'thin'
                });
            }
            if (modes.trState === 'viable' || modes.trState === 'thin') {
                out.push({
                    title: 'Trick Room',
                    who: [...modes.tr, ...modes.slowMode],
                    note: modes.trState === 'viable'
                        ? `${modes.slowMode.length} attackers at ≤${TIER.slow} Speed; room covers T2–T5`
                        : `only ${modes.slowMode[0].label} is slow enough — thin, one abuser is not a plan`,
                    weak: modes.trState === 'thin'
                });
            }
        }
        if (weather && weather.abusers.length) {
            const setter = weather.setters[0];
            const viaMega = setter.isMega && setter.preMegaSpeed != null;
            out.push({
                title: `${weather.name} engine`,
                who: [...weather.setters, ...weather.abusers],
                note: `${setter.label} sets ${weather.name}${viaMega ? ' only after Mega Evolving' : ' on entry'}; ${joinAnd(weather.abusers.map(m => m.label))} ${weather.abusers.length > 1 ? 'profit' : 'profits'}`
            });
        }
        if (format === 'Doubles') {
            const rd = mons.filter(m => m.tools.redirect);
            const carry = mons.filter(m => m.offense >= TIER.attacker && !m.tools.redirect)
                .sort((a, b) => b.offense - a.offense)[0];
            if (rd.length && carry) {
                out.push({
                    title: 'Redirect + carry',
                    who: [rd[0], carry],
                    note: `${rd[0].label} absorbs single-target hits for ${carry.label} (${carry.offense} ${carry.physical ? 'Atk' : 'SpA'}); spread moves ignore it`
                });
            }
        }
        if (megas.length) {
            const m = megas.slice().sort((a, b) => b.offense - a.offense)[0];
            out.push({
                title: `Mega ${m.label}`,
                who: [m],
                note: `${m.speed} Speed${m.preMegaSpeed && m.preMegaSpeed !== m.speed ? ` (${m.preMegaSpeed} before)` : ''}, ${m.offense} ${m.physical ? 'Atk' : 'SpA'}${megas.length > 1 ? '; only one Mega per battle' : ''}`
            });
        }
        if (!out.length) {
            const top = mons.slice().sort((a, b) => b.offense - a.offense).slice(0, 2);
            out.push({ title: 'Raw offense', who: top, note: `no speed mode or engine — ${top.map(m => `${m.label} ${m.offense} ${m.physical ? 'Atk' : 'SpA'}`).join(', ')} carry` });
        }
        if (modes.both) {
            out.forEach(w => {
                if (w.title === 'Tailwind offense') w.note += ' · excludes your Trick Room plan';
                if (w.title === 'Trick Room') w.note += ' · excludes your Tailwind plan';
            });
        }
        return out.slice(0, 4);
    }

    /* ---- gaps -------------------------------------------------------- */

    function buildGaps(rep) {
        const gaps = [];
        const { modes, mons, format, stack } = rep;
        const add = (sev, text) => gaps.push({ sev, text });

        if (format === 'Doubles') {
            const control = new Set([...modes.tw, ...modes.tr, ...modes.speedDrop].map(m => m.i));
            if (!control.size) {
                add('high', `No speed control (no Tailwind, Trick Room or speed drop). Your fastest is ${rep.fastest.label} at ${rep.fastest.speed}; anything faster moves first all game.`);
            } else if (control.size === 1) {
                const only = mons.find(m => control.has(m.i));
                add('med', `${only.label} is your only speed control — Fake Out, Taunt or a KO on it stalls the plan.`);
            }
            if (modes.both) {
                add('high', `Tailwind (${listNames(modes.tw)}) and Trick Room (${listNames(modes.tr)}) reverse each other's value: Tailwind's ×2 leaves your fast mons last under a room. ${modes.fastMode.length} fast and ${modes.slowMode.length} slow attackers means two half-teams — in bring-4 you commit to one plan per matchup and never lead both setters together.`);
            }
            if (modes.trState === 'empty') add('high', `Trick Room (${listNames(modes.tr)}) has no payoff: no attacker at ≤${TIER.slow} Speed.`);
            if (modes.twState === 'empty') add('high', `Tailwind (${listNames(modes.tw)}) has no payoff: no attacker above ${TIER.slow} Speed to use it.`);
            if (modes.roomRisk) add('med', `Opposing Trick Room: ${modes.aboveSlow.length} of ${mons.length} are above ${TIER.slow} Speed and nothing answers a room (no Trick Room, Taunt or Fake Out).`);
            if (!rep.tool('protect').length && mons.length >= 4) add('low', 'No Protect on the team — no way to scout or stall a speed-control turn.');
            if (!rep.spreadUsers.length && mons.length >= 4) add('low', 'No spread damage — every KO has to come from single-target hits.');
        } else {
            if (!rep.tool('hazards').length && mons.length >= 4) add('low', 'No hazards — switch-ins take no chip.');
            if (rep.tool('hazards').length && !rep.tool('removal').length) add('low', 'Hazards but no removal — you cannot clear their side of yours.');
        }

        stack.filter(r => r.weak.length >= 2 && !r.resist.length)
            .sort((a, b) => b.weak.length - a.weak.length).slice(0, 2)
            .forEach(r => add(r.weak.length >= 3 ? 'high' : 'med', `${r.type}: ${listNames(r.weak)} weak, nothing resists.`));

        const total = rep.phys + rep.spec;
        if (total >= 6 && (rep.phys / total >= 0.75 || rep.spec / total >= 0.75)) {
            const kind = rep.phys > rep.spec ? 'physical' : 'special';
            add('low', `${Math.max(rep.phys, rep.spec)} of ${total} attacks are ${kind} — one ${kind} wall or Intimidate-style answer blunts most of the team.`);
        }
        if (rep.holes.length && rep.holes.length <= 6 && total >= 8) {
            add('low', `No super-effective move into ${joinAnd(rep.holes)}.`);
        }
        const order = { high: 0, med: 1, low: 2 };
        return gaps.sort((a, b) => order[a.sev] - order[b.sev]).slice(0, 6);
    }

    function buildArchetype(rep) {
        const { modes, weather, format } = rep;
        if (format === 'Singles') {
            const hz = rep.tool('hazards').length, pv = rep.tool('pivot').length;
            if (hz && pv) return 'Hazard + pivot';
            if (hz) return 'Hazard offense';
            if (weather && weather.abusers.length) return `${weather.name} offense`;
            return 'Balanced';
        }
        const viable = s => s === 'viable' || s === 'thin';
        const split = modes.both && viable(modes.twState) && viable(modes.trState);
        if (weather && weather.abusers.length) return `${weather.name} offense${split ? ' · Tailwind / Trick Room split' : ''}`;
        if (split) return 'Dual speed mode (Tailwind / Trick Room)';
        if (modes.twState === 'viable') return 'Tailwind offense';
        if (modes.trState === 'viable') return 'Trick Room';
        if (rep.tool('redirect').length) return 'Redirect offense';
        return 'Balanced offense';
    }

    /* ------------------------------------------------------------------ */
    /* meta threat aggregation (engine results from analysis.js)           */
    /* ------------------------------------------------------------------ */

    function koInfo(lbl) {
        if (!lbl) return { n: 0, pct: 0 };
        let m = /(\d+(?:\.\d+)?)% chance to (O|\d)HKO/.exec(lbl);
        if (m) return { n: m[2] === 'O' ? 1 : +m[2], pct: +m[1] };
        m = /Guaranteed (O|\d)HKO/.exec(lbl);
        if (m) return { n: m[1] === 'O' ? 1 : +m[1], pct: 100 };
        return { n: 0, pct: 0 };
    }

    function shortKo(lbl) {
        const k = koInfo(lbl);
        if (!k.n) return '';
        const tier = k.n === 1 ? 'OHKO' : `${k.n}HKO`;
        return k.pct >= 100 ? tier : `${Math.round(k.pct)}% ${tier}`;
    }

    function aggregateThreats(rep, threats) {
        if (!threats || !threats.length) return null;
        const per = rep.mons.map(() => ({ ohko: [], twohko: [], diesTo: [], outspeeds: 0, tie: 0, loses: [] }));
        threats.forEach(t => {
            rep.mons.forEach((m, idx) => {
                const a = per[idx];
                const off = (t.offensiveChecks || []).find(c => norm(c.species) === norm(m.species));
                if (off) {
                    const k = koInfo(off.koLabel);
                    const entry = { name: t.name, move: off.move, pct: k.pct, max: off.maxPercent, faster: m.speed > (t.threatSpeed || 0) };
                    if (k.n === 1 && k.pct >= 50) a.ohko.push(entry);
                    else if (k.n === 2 && k.pct >= 50) a.twohko.push(entry);
                }
                const def = (t.defensiveHits || []).find(c => norm(c.species) === norm(m.species));
                if (def) {
                    const k = koInfo(def.koLabel);
                    if (k.n === 1 && k.pct >= 50) a.diesTo.push({ name: t.name, move: def.move, pct: k.pct, faster: (t.threatSpeed || 0) > m.speed });
                }
                if (t.threatSpeed != null) {
                    if (m.speed > t.threatSpeed) a.outspeeds++;
                    else if (m.speed === t.threatSpeed) a.tie++;
                    else a.loses.push(t.name);
                }
            });
        });
        return {
            per,
            groups: {
                critical: threats.filter(t => t.dangerLevel === 'critical'),
                warning: threats.filter(t => t.dangerLevel === 'warning'),
                covered: threats.filter(t => t.dangerLevel === 'covered')
            },
            total: threats.length
        };
    }

    /* ------------------------------------------------------------------ */
    /* rendering                                                           */
    /* ------------------------------------------------------------------ */

    function monImg(m, cls) {
        return `<img class="${cls || 'tr-sprite'}" src="${esc(spriteUrl(m.p || m))}" alt="${esc(m.label || m.species)}" loading="lazy">`;
    }

    function chip(text, tone) {
        return `<span class="tr-chip${tone ? ' tr-chip--' + tone : ''}">${esc(text)}</span>`;
    }

    function typeChips(types) {
        return types.map(t => `<img class="tr-type" src="${esc(typeIcon(t))}" alt="${esc(t)}" title="${esc(t)}">`).join('');
    }

    function empty(msg) { return `<p class="tr-empty">${esc(msg)}</p>`; }

    function card(title, body, cls) {
        return `<section class="tr-card${cls ? ' ' + cls : ''}"><h4 class="tr-card__title">${esc(title)}</h4>${body}</section>`;
    }

    function renderHead(rep) {
        const legal = rep.mons.filter(m => m.legal.eligible).length;
        const fmt = rep.format === 'Doubles' ? 'Doubles · bring 4, lead 2' : 'Singles · bring 3';
        const tone = legal === rep.size ? 'ok' : 'bad';
        return `<header class="tr-head">
            <div class="tr-head__left"><h3 class="tr-head__title">Team Analysis</h3><span class="tr-pill">${esc(fmt)}</span></div>
            <div class="tr-head__right">${chip(`Champions legal ${legal}/${rep.size}`, tone)}${rep.megas.length ? chip(`${rep.megas.length > 1 ? rep.megas.length + ' Mega Stones' : 'Mega: ' + rep.megas[0].label}`, rep.megas.length > 1 ? 'warn' : 'mega') : ''}</div>
        </header>`;
    }

    function renderFlags(rep) {
        if (!rep.flags.length) return '';
        return `<ul class="tr-flags">${rep.flags.map(f => `<li class="tr-flag tr-flag--${f.tone}">${esc(f.text)}</li>`).join('')}</ul>`;
    }

    function tile(titleText, value, sub, tone) {
        return `<div class="tr-tile${tone ? ' tr-tile--' + tone : ''}"><span class="tr-tile__label">${esc(titleText)}</span><strong class="tr-tile__value">${esc(value)}</strong><span class="tr-tile__sub">${esc(sub)}</span></div>`;
    }

    function overviewTiles(rep) {
        const tiles = [];
        const { modes } = rep;
        if (rep.format === 'Doubles') {
            const ctl = [];
            if (modes.tw.length) ctl.push('Tailwind');
            if (modes.tr.length) ctl.push('Trick Room');
            if (modes.speedDrop.length) ctl.push('Speed drop');
            tiles.push(tile('Speed control', ctl.length ? ctl.join(' · ') : 'None',
                ctl.length ? `Tailwind ${modes.twState === 'none' ? '—' : modes.twState} · Room ${modes.trState === 'none' ? '—' : modes.trState}` : `Fastest ${rep.fastest.speed} Spe`,
                ctl.length ? (modes.both ? 'warn' : '') : 'bad'));
            tiles.push(tile('Damage', `${rep.phys} phys · ${rep.spec} spec`,
                `Spread ${rep.spreadUsers.length} · Priority ${rep.priorityUsers.length} · Protect ${rep.tool('protect').length}`, ''));
        } else {
            const hz = rep.tool('hazards').length, rm = rep.tool('removal').length;
            tiles.push(tile('Hazards', hz ? `${hz} setter${hz > 1 ? 's' : ''}` : 'None', rm ? `${rm} removal` : 'No removal', hz && !rm ? 'warn' : ''));
            tiles.push(tile('Damage', `${rep.phys} phys · ${rep.spec} spec`, `Pivots ${rep.tool('pivot').length} · Priority ${rep.priorityUsers.length}`, ''));
        }
        const worst = rep.stack.filter(r => r.weak.length >= 2).sort((a, b) => (b.weak.length - b.resist.length) - (a.weak.length - a.resist.length))[0];
        tiles.push(tile('Shared weakness', worst ? `${worst.type} ×${worst.weak.length}` : 'No stack',
            worst ? `${worst.resist.length} resist${worst.resist.length === 1 ? '' : 's'}` : 'Nothing weak 2+ times',
            worst ? (worst.resist.length ? 'warn' : 'bad') : 'ok'));
        const mg = rep.megas;
        tiles.push(tile('Mega', mg.length ? (mg.length > 1 ? `${mg.length} stones` : mg[0].label) : 'None',
            mg.length > 1 ? 'Pick one per battle' : mg.length ? `${mg[0].speed} Spe${mg[0].preMegaSpeed && mg[0].preMegaSpeed !== mg[0].speed ? ` (was ${mg[0].preMegaSpeed})` : ''}` : 'No Mega Stone',
            mg.length > 1 ? 'warn' : ''));
        return tiles;
    }

    function renderOverview(rep, agg) {
        const modeBits = [];
        if (rep.format === 'Doubles') {
            if (rep.modes.fastMode.length) modeBits.push(`Fast: ${listNames(rep.modes.fastMode, 4)}`);
            if (rep.modes.slowMode.length) modeBits.push(`Slow: ${listNames(rep.modes.slowMode, 4)}`);
        }
        const hero = `<section class="tr-card tr-hero"><div><span class="tr-eyebrow">Game plan</span><h4 class="tr-hero__title">${esc(rep.archetype)}</h4></div>
            <div class="tr-hero__meta">${modeBits.map(b => chip(b)).join('')}</div></section>`;

        const win = rep.winCons.map(w => `<li class="tr-list__item${w.weak ? ' tr-list__item--weak' : ''}">
            <div class="tr-list__head"><strong>${esc(w.title)}</strong><span class="tr-sprites">${w.who.map(m => monImg(m, 'tr-sprite tr-sprite--xs')).join('')}</span></div>
            <p>${esc(w.note)}</p></li>`).join('');

        const gapsList = rep.gaps.slice();
        if (agg && agg.groups.critical.length) {
            gapsList.unshift({ sev: 'high', text: `Critical meta gaps: ${agg.groups.critical.slice(0, 4).map(t => label(t.name)).join(', ')}${agg.groups.critical.length > 4 ? ` +${agg.groups.critical.length - 4}` : ''} (see Threats).` });
        }
        const gaps = gapsList.length
            ? gapsList.slice(0, 6).map(g => `<li class="tr-list__item tr-sev--${g.sev}"><p>${esc(g.text)}</p></li>`).join('')
            : '<li class="tr-list__item tr-sev--ok"><p>No structural gaps found.</p></li>';

        return `${hero}${grid(overviewTiles(rep), 4)}${grid([
            card('How it wins', `<ul class="tr-list">${win}</ul>`),
            card('Gaps', `<ul class="tr-list">${gaps}</ul>`)
        ], 2)}`;
    }

    function leadCard(o, rep, idx) {
        const sprites = o.pair.map(m => monImg(m, 'tr-sprite tr-sprite--md')).join('');
        const names = o.pair.map(m => m.label).join(' + ');
        const back = o.backs && o.backs.length ? `<div class="tr-lead__row"><span class="tr-lead__k">Back</span><span>${esc(o.backs.map(m => m.label).join(', '))}</span></div>` : '';
        const shared = o.shared && o.shared.length ? `<div class="tr-lead__row tr-lead__row--warn"><span class="tr-lead__k">Shared weak</span><span>${esc(o.shared.join(', '))}</span></div>` : '';
        const conflict = /conflict/.test(o.mode);
        return `<section class="tr-card tr-lead${conflict ? ' tr-lead--conflict' : ''}">
            <div class="tr-lead__top"><span class="tr-rank">${idx + 1}</span><div class="tr-sprites">${sprites}</div></div>
            <h4 class="tr-lead__names">${esc(names)}</h4>
            ${chip(o.mode, conflict ? 'bad' : '')}
            <p class="tr-lead__plan">${esc(o.plan)}</p>${back}${shared}</section>`;
    }

    function renderLeads(rep) {
        if (rep.leads.kind === 'none') return empty('Add at least two Pokémon to see lead options.');
        const note = rep.format === 'Doubles'
            ? 'Ranked lead pairs with the two best back Pokémon (bring 4). Pairs that stack weaknesses or pit Tailwind against Trick Room are penalised.'
            : 'Ranked openers with the first switch-in that resists their weaknesses (bring 3).';
        return `<p class="tr-note">${esc(note)}</p>${grid(rep.leads.options.map((o, i) => leadCard(o, rep, i)), rep.format === 'Doubles' ? 2 : 3)}`;
    }

    function speedControlLines(rep) {
        const lines = [];
        const { modes } = rep;
        const names = ms => ms.map(m => m.label).join(', ');
        if (rep.format === 'Doubles') {
            lines.push(modes.tw.length ? `Tailwind: ${names(modes.tw)} → ${modes.fastMode.length} fast attacker${modes.fastMode.length === 1 ? '' : 's'} benefit` : 'Tailwind: none');
            lines.push(modes.tr.length ? `Trick Room: ${names(modes.tr)} → ${modes.slowMode.length} slow attacker${modes.slowMode.length === 1 ? '' : 's'} benefit` : 'Trick Room: none');
            if (modes.speedDrop.length) lines.push(`Speed drops: ${names(modes.speedDrop)}`);
            if (modes.both) lines.push('Conflict: Tailwind and Trick Room cancel out each other\'s Speed advantage — choose one plan per matchup.');
            const ans = modes.answersRoom;
            lines.push(ans.length ? `Answers to an opposing room: ${ans.map(m => `${m.label} (${m.tools.trickroom ? 'Trick Room' : m.tools.taunt ? 'Taunt/Encore' : 'Fake Out'})`).join(', ')}` : 'Answers to an opposing room: none');
        }
        rep.megas.forEach(m => {
            if (m.preMegaSpeed && m.preMegaSpeed !== m.speed) lines.push(`${m.label}: ${m.preMegaSpeed} → ${m.speed} Spe on Mega (acts at ${m.speed} the turn it evolves)`);
        });
        return lines;
    }

    function ladderRows(rep, threats, mode) {
        const hasTw = rep.modes.tw.length > 0;
        const mine = rep.mons.map(m => ({ name: m.label, mine: true, base: m.speed, val: mode === 'tailwind' ? m.speed * 2 : m.speed }));
        const meta = (threats || []).filter(t => t.threatSpeed != null).slice(0, 16)
            .map(t => ({ name: label(t.name), mine: false, base: t.threatSpeed, val: t.threatSpeed, rank: t.rank }));
        const rows = mine.concat(meta);
        rows.sort((a, b) => mode === 'room' ? (a.val - b.val) : (b.val - a.val));
        return { rows, hasTw };
    }

    function renderSpeed(rep, threats) {
        const lines = speedControlLines(rep);
        const modes = [
            { id: 'normal', label: 'Base' },
            { id: 'tailwind', label: 'Tailwind ×2' },
            { id: 'room', label: 'Trick Room' }
        ];
        const { rows } = ladderRows(rep, threats, state.speedMode);
        const max = Math.max(1, ...rows.map(r => r.val));
        const ladder = rows.map(r => `<div class="tr-lad__row${r.mine ? ' tr-lad__row--mine' : ''}">
            <span class="tr-lad__name">${esc(r.name)}${r.rank ? `<em>#${r.rank}</em>` : ''}</span>
            <span class="tr-lad__bar"><i style="width:${Math.round((r.val / max) * 100)}%"></i></span>
            <span class="tr-lad__val">${r.val}</span></div>`).join('');
        const toggle = `<div class="tr-seg" role="group" aria-label="Speed view">${modes.map(m =>
            `<button type="button" class="tr-seg__btn${state.speedMode === m.id ? ' is-active' : ''}" data-tr-speed="${m.id}">${m.label}</button>`).join('')}</div>`;
        const note = state.speedMode === 'room'
            ? 'Trick Room: slowest moves first (top row). Priority still acts before Speed.'
            : state.speedMode === 'tailwind'
                ? 'Your Pokémon at ×2; meta benchmarks unboosted.'
                : (threats && threats.length ? 'Level 50 Speed with your nature and investment; meta values from ranked builds.' : 'Meta benchmarks load with the Threats data.');
        return grid([
            card('Speed control', `<ul class="tr-lines">${lines.map(l => `<li>${esc(l)}</li>`).join('') || '<li>No speed tools.</li>'}</ul>`),
            card('Speed ladder', `${toggle}<p class="tr-note">${esc(note)}</p><div class="tr-lad">${ladder}</div>`)
        ], 2);
    }

    function koChips(list, cls) {
        if (!list.length) return '<span class="tr-dash">—</span>';
        const shown = list.slice(0, 5).map(e => {
            const tip = `${e.move}${e.max ? ' ' + e.max + '%' : ''}${e.pct && e.pct < 100 ? ' (' + Math.round(e.pct) + '% to KO)' : ''}${e.faster ? (cls === 'die' ? ' · outspeeds you' : ' · you outspeed') : ''}`;
            return `<span class="tr-chip tr-chip--${cls}" title="${esc(tip)}">${esc(label(e.name))}${e.faster ? ' ⚡' : ''}</span>`;
        }).join('');
        return shown + (list.length > 5 ? `<span class="tr-more">+${list.length - 5}</span>` : '');
    }

    function renderDamage(rep, agg) {
        if (!agg) return empty('Calculating against ranked meta builds…');
        const cards = rep.mons.map((m, i) => {
            const a = agg.per[i];
            return `<section class="tr-card tr-dmg">
                <div class="tr-dmg__head">${monImg(m, 'tr-sprite tr-sprite--sm')}<div><strong>${esc(m.label)}</strong><span>${m.speed} Spe · ${m.stats.hp || '?'} HP</span></div></div>
                <div class="tr-dmg__row"><span class="tr-dmg__k">OHKOs</span><span class="tr-dmg__v">${koChips(a.ohko, 'ko')}</span></div>
                <div class="tr-dmg__row"><span class="tr-dmg__k">2HKOs</span><span class="tr-dmg__v">${koChips(a.twohko, 'two')}</span></div>
                <div class="tr-dmg__row"><span class="tr-dmg__k">Dies to</span><span class="tr-dmg__v">${koChips(a.diesTo, 'die')}</span></div>
                <div class="tr-dmg__row"><span class="tr-dmg__k">Outspeeds</span><span class="tr-dmg__v"><span class="tr-num">${a.outspeeds}</span> of ${agg.total}${a.tie ? ` · ${a.tie} tie${a.tie > 1 ? 's' : ''}` : ''}</span></div>
            </section>`;
        });
        return `<p class="tr-note">Best move per matchup against ${agg.total} ranked meta builds, Lv 50. ⚡ marks who moves first; a percentage in the tooltip means the KO is not guaranteed.</p>${grid(cards, 3)}`;
    }

    function threatLine(t, rep) {
        const bits = [];
        const b = t.bestTeamAnswer;
        if (b) {
            const ko = shortKo(b.koLabel);
            bits.push(`Answer: ${label(b.species)} ${b.move} ${b.minPercent}–${b.maxPercent}%${ko ? ' · ' + ko : ''}${b.outspeedsThreat ? ' · faster' : b.underspeedsThreat ? ' · slower' : ' · speed tie'}`);
        } else if (t.teamCanHitSE > 0) {
            bits.push(`Type-only answer (${t.teamCanHitSE} SE hitter${t.teamCanHitSE > 1 ? 's' : ''})`);
        } else {
            bits.push('No answer');
        }
        const victims = (t.defensiveHits || []).filter(h => { const k = koInfo(h.koLabel); return k.n === 1 && k.pct >= 50; });
        if (victims.length) bits.push(`OHKOs ${victims.slice(0, 3).map(v => label(v.species)).join(', ')}${victims.some(v => v.threatOutspeeds) ? ' (outspeeds)' : ''}`);
        return bits.join(' — ');
    }

    function threatRow(t, rep) {
        return `<li class="tr-thr tr-thr--${t.dangerLevel}">
            <img class="tr-sprite tr-sprite--xs" src="${esc(spriteUrl({ species: t.name }))}" alt="${esc(t.name)}" loading="lazy">
            <div><strong>${esc(label(t.name))}</strong><em>#${t.rank}</em><p>${esc(threatLine(t, rep))}</p></div></li>`;
    }

    function renderThreats(rep, agg, threats) {
        const stackRows = rep.stack.filter(r => r.weak.length >= 2).sort((a, b) => b.weak.length - a.weak.length).slice(0, 6);
        const typeCard = card('Type pressure', `
            <div class="tr-typeblock"><span class="tr-typeblock__k">Stacked weaknesses</span><div class="tr-typeblock__v">${stackRows.length
                ? stackRows.map(r => `<span class="tr-tchip${r.resist.length ? '' : ' tr-tchip--bad'}" title="${esc(listNames(r.weak))} weak · ${r.resist.length} resist"><img src="${esc(typeIcon(r.type))}" alt="${esc(r.type)}">×${r.weak.length}${r.resist.length ? '' : ' no resist'}</span>`).join('')
                : '<span class="tr-dash">none</span>'}</div></div>
            <div class="tr-typeblock"><span class="tr-typeblock__k">No super-effective hit</span><div class="tr-typeblock__v">${rep.holes.length
                ? rep.holes.map(t => `<span class="tr-tchip"><img src="${esc(typeIcon(t))}" alt="${esc(t)}">${esc(t)}</span>`).join('')
                : '<span class="tr-dash">full coverage</span>'}</div></div>`);
        if (!agg) return `${typeCard}${empty('Calculating against ranked meta builds…')}`;
        const g = agg.groups;
        const col = (title, list, tone, max) => card(`${title} (${list.length})`,
            list.length ? `<ul class="tr-thrs">${list.slice(0, max).map(t => threatRow(t, rep)).join('')}</ul>${list.length > max ? `<p class="tr-more">+${list.length - max} more</p>` : ''}` : '<p class="tr-dash">None</p>', `tr-card--${tone}`);
        return `${typeCard}${grid([col('Gaps', g.critical, 'bad', 5), col('Caution', g.warning, 'warn', 5), col('Covered', g.covered, 'ok', 5)], 3)}`;
    }

    function renderRoster(rep) {
        const cards = rep.mons.map(m => {
            const attacks = m.moves.map(mv => {
                const cls = mv.damaging ? (mv.stab ? 'stab' : 'cov') : 'util';
                const pr = KEY.protect.includes(mv.key) ? ' tr-mv--protect' : '';
                return `<li class="tr-mv tr-mv--${cls}${pr}">${mv.type ? `<img src="${esc(typeIcon(mv.type))}" alt="${esc(mv.type)}">` : ''}<span>${esc(mv.name)}</span>${mv.spread ? '<em>spread</em>' : mv.priority > 0 ? `<em>+${mv.priority}</em>` : ''}</li>`;
            }).join('');
            const weak = [];
            allTypeNames().forEach(t => { const e = eff(t, m.types); if (e > 1) weak.push(e >= 4 ? `${t} ×4` : t); });
            const flagMega = m.isMega ? chip('Mega', 'mega') : '';
            return `<section class="tr-card tr-ros">
                <div class="tr-ros__head">${monImg(m, 'tr-sprite tr-sprite--md')}<div class="tr-ros__id"><strong>${esc(m.label)}</strong><span class="tr-types">${typeChips(m.types)}</span>
                    <span class="tr-ros__sub">${esc([m.item, m.ability].filter(Boolean).join(' · ') || '—')}</span></div></div>
                <div class="tr-stats"><span><b>${m.speed}</b>Spe</span><span><b>${m.stats.hp || '–'}</b>HP</span><span><b>${m.stats.def || '–'}</b>Def</span><span><b>${m.stats.spd || '–'}</b>SpD</span><span><b>${m.offense}</b>${m.physical ? 'Atk' : 'SpA'}</span></div>
                <div class="tr-ros__tags">${flagMega}${m.tags.slice(0, 4).map(t => chip(t)).join('')}</div>
                <ul class="tr-mvs">${attacks}</ul>
                <div class="tr-ros__weak"><span>Weak</span>${weak.length ? weak.map(w => `<i>${esc(w)}</i>`).join('') : '<i>none</i>'}</div>
            </section>`;
        });
        return grid(cards, 3);
    }

    TR.renderHtml = function (rep, threats) {
        if (!rep || !rep.size) return `<div class="tr">${empty('Add Pokémon to see analysis.')}</div>`;
        const agg = aggregateThreats(rep, threats);
        const panels = {
            overview: renderOverview(rep, agg),
            leads: renderLeads(rep),
            speed: renderSpeed(rep, threats),
            damage: renderDamage(rep, agg),
            threats: renderThreats(rep, agg, threats),
            roster: renderRoster(rep)
        };
        const tabs = TAB_LIST.map(t => `<button type="button" role="tab" class="tr-tab${state.tab === t.id ? ' is-active' : ''}" aria-selected="${state.tab === t.id}" data-tr-tab="${t.id}">${t.label}</button>`).join('');
        return `<div class="tr" data-format="${esc(rep.format)}">
            ${renderHead(rep)}${renderFlags(rep)}
            <nav class="tr-tabs" role="tablist" aria-label="Team analysis views">${tabs}</nav>
            ${TAB_LIST.map(t => `<div class="tr-panel" role="tabpanel" data-tr-panel="${t.id}"${state.tab === t.id ? '' : ' hidden'}>${panels[t.id]}</div>`).join('')}
        </div>`;
    };

    /* ------------------------------------------------------------------ */
    /* mounting                                                            */
    /* ------------------------------------------------------------------ */

    let _mount = null;
    let _report = null;
    let _threats = null;

    function bind(el) {
        if (el.__trBound) return;
        el.__trBound = true;
        el.addEventListener('click', ev => {
            const tabBtn = ev.target.closest && ev.target.closest('[data-tr-tab]');
            if (tabBtn && el.contains(tabBtn)) { state.tab = tabBtn.getAttribute('data-tr-tab'); redraw(); return; }
            const spd = ev.target.closest && ev.target.closest('[data-tr-speed]');
            if (spd && el.contains(spd)) { state.speedMode = spd.getAttribute('data-tr-speed'); redraw(); }
        });
    }

    function redraw() {
        if (!_mount || !_report) return;
        _mount.innerHTML = TR.renderHtml(_report, _threats);
    }

    /** Analyze and draw the team. `mount` defaults to #team-report. */
    TR.render = function (activeMons, format, mount) {
        const el = mount || (typeof document !== 'undefined' ? document.getElementById('team-report') : null);
        if (!el) return null;
        _mount = el;
        _threats = null;
        _report = analyzeTeam(activeMons, format);
        bind(el);
        redraw();
        return _report;
    };

    /** Called when meta-threat calcs finish (async). */
    TR.setThreats = function (threatResults) {
        _threats = threatResults || [];
        redraw();
    };

    TR.clear = function (message) {
        _report = null; _threats = null;
        if (_mount) _mount.innerHTML = `<div class="tr">${empty(message || 'Add Pokémon to see analysis.')}</div>`;
    };

    TR.ui = { grid, chip, tile, card, esc, label, typeIcon, spriteUrl, koInfo: null };
    TR.analyze = analyzeTeam;
    TR.aggregateThreats = aggregateThreats;
    TR.koInfo = koInfo;
    TR.ui.koInfo = koInfo;
    TR.shortKo = shortKo;
    TR.rowSizes = rowSizes;
    TR.TIER = TIER;

    global.TeamReport = TR;
    if (typeof module !== 'undefined' && module.exports) module.exports = TR;
})(typeof globalThis !== 'undefined' ? globalThis : this);
