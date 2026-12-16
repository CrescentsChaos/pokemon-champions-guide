/**
 * Moves whose behavior is not (fully) described by moves.json `effects` (stage 1b). Pure logic, no DOM.
 *   IMPL[key]       status-move handlers: { target, run(b, user, t, info) -> bool }
 *   AFTER_HIT[key]  damaging moves: run after a hit landed: (b, user, t, info, out)
 *   BEFORE[key]     damaging moves: pre-use check, return a failure string or null: (b, user, info)
 *   POST[key]       after the move finished: (b, user, info, anyHit)
 *   CALC[key]       damaging moves whose special rule (variable power, stat source, type effectiveness...) BattleCalc already implements
 * UMD: Node (require) and browser (window.Sim.Moves).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.Moves = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const IMPL = {}, AFTER_HIT = {}, BEFORE = {}, POST = {}, UNIMPL = {}, POWER = {}, HITS = {}, DELAYED = {};
    const S = (key, target, run) => { IMPL[key] = { target, run }; };
    const SCREENS = ['reflect', 'lightScreen', 'auroraVeil'];
    const stage = (b, m, ks) => ks.reduce((o, k) => { o[k] = m.boosts[k]; return o; }, {});

    // Damaging moves whose special rule lives in BattleCalc (verified one by one in tests/sim/moves.test.js)
    const CALC = new Set(('facade,grassknot,lowkick,heavyslam,heatcrash,weatherball,hex,flail,reversal,gyroball,electroball,eruption,waterspout,storedpower,powertrip,bodypress,psyshock,foulplay,freezedry,' +
        'darkestlariat,sacredsword,crushgrip,ragefist,lastrespects,acrobatics,bulletseed,doublehit,pinmissile,tailslap,iciclespear,rockblast,bonerush,watershuriken,twinbeam,dragondarts,aerialace,aurasphere,smartstrike,' +
        'shadowpunch,kowtowcleave,petalblizzard,boomburst,earthquake,surf,knockoff').split(','));

    // ------------------------------------------------------------------ status moves
    S('haze', 'field', (b) => { b.allActive().forEach((m) => { Object.keys(m.boosts).forEach((k) => { m.boosts[k] = 0; }); m.critStage = 0; }); b.addLog('field', 'All stat changes were eliminated!'); return true; });
    S('gastroacid', 'normal', (b, u, t) => { if (['multitype', 'stancechange'].includes(b.abilityKey(t)) || t.abilitySuppressed) return b._fail(u); t.abilitySuppressed = true; b.addLog('ability', t.name + "'s ability was suppressed!"); return true; });
    S('painsplit', 'normal', (b, u, t) => { const avg = Math.floor((u.hp + t.hp) / 2); u.hp = Math.min(u.maxHp, avg); t.hp = Math.min(t.maxHp, avg); b.addLog('heal', 'The battlers shared their pain! (' + u.hp + ' / ' + t.hp + ')'); return true; });
    S('spite', 'normal', (b, u, t) => { const mv = t.lastMove && t.moves.find((m) => m.name === t.lastMove); if (!mv || mv.pp <= 0) return b._fail(u); mv.pp = Math.max(0, mv.pp - 4); b.addLog('volatile', t.name + "'s " + mv.name + ' lost PP!'); return true; });
    const swapItems = (b, u, t) => {
        if ((!u.item || u.itemConsumed) && (!t.item || t.itemConsumed)) return b._fail(u);
        if (b.abilityKey(t) === 'stickyhold' || (t.item && /ite( [XYZ])?$/.test(t.item) && b.data.megaStones.has(t.item.toLowerCase().replace(/[^a-z0-9]/g, '')))) return b._fail(u);
        const a = u.itemConsumed ? '' : u.item, c = t.itemConsumed ? '' : t.item;
        u.item = c; t.item = a; u.itemConsumed = false; t.itemConsumed = false; delete u.volatiles.choiceLock; delete t.volatiles.choiceLock;
        b.addLog('item', u.name + ' and ' + t.name + ' swapped items!'); return true;
    };
    S('trick', 'normal', swapItems); S('switcheroo', 'normal', swapItems);
    S('skillswap', 'normal', (b, u, t) => { const x = u.ability; u.ability = t.ability; t.ability = x; b.addLog('ability', u.name + ' and ' + t.name + ' swapped abilities!'); return true; });
    S('roleplay', 'normal', (b, u, t) => { u.ability = t.ability; b.addLog('ability', u.name + ' copied ' + t.name + "'s " + t.ability + '!'); return true; });
    S('entrainment', 'normal', (b, u, t) => { t.ability = u.ability; b.addLog('ability', t.name + ' acquired ' + u.ability + '!'); return true; });
    S('worryseed', 'normal', (b, u, t) => { t.ability = 'Insomnia'; if (t.status === 'slp') b.cureStatus(t, t.name + ' woke up!'); b.addLog('ability', t.name + ' acquired Insomnia!'); return true; });
    S('speedswap', 'normal', (b, u, t) => { const x = u.stats.spe; u.stats.spe = t.stats.spe; t.stats.spe = x; b.addLog('volatile', u.name + ' and ' + t.name + ' switched Speed!'); return true; });
    S('powerswap', 'normal', (b, u, t) => { ['atk', 'spa'].forEach((k) => { const x = u.boosts[k]; u.boosts[k] = t.boosts[k]; t.boosts[k] = x; }); b.addLog('boost', u.name + ' switched Attack and Sp. Atk changes with ' + t.name + '!'); return true; });
    S('guardswap', 'normal', (b, u, t) => { ['def', 'spd'].forEach((k) => { const x = u.boosts[k]; u.boosts[k] = t.boosts[k]; t.boosts[k] = x; }); b.addLog('boost', u.name + ' switched Defense and Sp. Def changes with ' + t.name + '!'); return true; });
    S('powersplit', 'normal', (b, u, t) => { ['atk', 'spa'].forEach((k) => { const v = Math.floor((u.stats[k] + t.stats[k]) / 2); u.stats[k] = v; t.stats[k] = v; }); b.addLog('volatile', u.name + ' shared its power with ' + t.name + '!'); return true; });
    S('guardsplit', 'normal', (b, u, t) => { ['def', 'spd'].forEach((k) => { const v = Math.floor((u.stats[k] + t.stats[k]) / 2); u.stats[k] = v; t.stats[k] = v; }); b.addLog('volatile', u.name + ' shared its guard with ' + t.name + '!'); return true; });
    S('psychup', 'normal', (b, u, t) => { Object.assign(u.boosts, t.boosts); u.critStage = t.critStage; b.addLog('boost', u.name + ' copied ' + t.name + "'s stat changes!"); return true; });
    S('topsyturvy', 'normal', (b, u, t) => { Object.keys(t.boosts).forEach((k) => { t.boosts[k] = -t.boosts[k]; }); b.addLog('boost', t.name + "'s stat changes were inverted!"); return true; });
    S('powertrick', 'self', (b, u) => { const x = u.stats.atk; u.stats.atk = u.stats.def; u.stats.def = x; b.addLog('volatile', u.name + ' switched its Attack and Defense!'); return true; });
    const trap = (b, u, t) => { if (t.volatiles.trapped) return b._fail(u); t.volatiles.trapped = { source: u }; b.addLog('volatile', t.name + ' can no longer escape!'); return true; };
    S('block', 'normal', trap); S('meanlook', 'normal', trap);
    S('magnetrise', 'self', (b, u) => { if (u.volatiles.magnetRise || u.volatiles.ingrain) return b._fail(u); u.volatiles.magnetRise = { turns: 5 }; b.addLog('volatile', u.name + ' levitated with electromagnetism!'); return true; });
    S('healbell', 'allySide', (b, u) => { b.sides[u.side].bring.forEach((m) => { if (!m.fainted && m.status) { m.status = null; m.statusTurns = 0; m.toxicN = 0; } }); b.addLog('status', 'A bell chimed! The team was cured of status conditions.'); return true; });
    S('tidyup', 'self', (b, u) => { b.sides.forEach((s) => { ['stealthRock', 'spikes', 'toxicSpikes', 'stickyWeb'].forEach((k) => { delete s.cond[k]; }); }); b.allActive().forEach((m) => { delete m.volatiles.substitute; }); b.addLog('field', 'Hazards and substitutes were cleared!'); b.boost(u, { atk: 1, spe: 1 }, u, 'Tidy Up'); return true; });
    S('lockon', 'normal', (b, u, t) => { u.volatiles.lockOn = { uid: t.uid }; b.addLog('volatile', u.name + ' took aim at ' + t.name + '!'); return true; });
    S('destinybond', 'self', (b, u) => { u.volatiles.destinyBond = true; b.addLog('volatile', u.name + ' is trying to take its foe down with it!'); return true; });
    S('recycle', 'self', (b, u) => { if (u.item || !u.lastItem) return b._fail(u); u.item = u.lastItem; u.itemConsumed = false; b.addLog('item', u.name + ' found one ' + u.item + '!'); return true; });
    S('conversion', 'self', (b, u) => { const ts = [...new Set(u.moves.map((m) => m.rec.type))].filter((x) => !u.types.includes(x)); if (!ts.length) return b._fail(u); const t = ts[b.random(ts.length, 'Conversion type')]; u.types = [t]; b.addLog('volatile', u.name + ' became ' + t + ' type!'); return true; });
    S('reflecttype', 'normal', (b, u, t) => { u.types = t.types.slice(); b.addLog('volatile', u.name + ' copied ' + t.name + "'s types!"); return true; });
    S('soak', 'normal', (b, u, t) => { t.types = ['Water']; b.addLog('volatile', t.name + ' transformed into the Water type!'); return true; });
    S('fairylock', 'field', (b) => { b.field.fairyLock = 2; b.addLog('field', 'No one will be able to run away during the next turn!'); return true; });
    S('allyswitch', 'self', (b, u) => {
        const a = b.allyOf(u); if (!a) return b._fail(u);
        const s = b.sides[u.side]; const i = u.slot, j = a.slot; s.active[i] = a; s.active[j] = u; u.slot = j; a.slot = i;
        b.addLog('switch', u.name + ' and ' + a.name + ' switched places!'); return true;
    });
    S('afteryou', 'normal', (b, u, t) => { const a = b.queue.find((x) => x.type === 'move' && x.mon === t); if (!a) return b._fail(u); a.forcedPriority = 99; b.addLog('volatile', t.name + ' took the kind offer!'); return true; });
    S('quash', 'normal', (b, u, t) => { const a = b.queue.find((x) => x.type === 'move' && x.mon === t); if (!a) return b._fail(u); a.forcedPriority = -99; b.addLog('volatile', t.name + "'s move was postponed!"); return true; });
    S('instruct', 'normal', (b, u, t) => {
        const mv = t.lastMove && t.moves.find((m) => m.name === t.lastMove);
        if (!mv || mv.pp <= 0 || ['Instruct', 'Struggle'].includes(mv.name)) return b._fail(u);
        b.queue.push({ type: 'move', mon: t, mv, rec: mv.rec, target: null, forcedPriority: 99, instructed: true, tie: 0 });
        b.addLog('volatile', t.name + ' followed the instruction!'); return true;
    });
    S('copycat', 'self', (b, u) => { const n = b.lastMoveUsed; if (!n || ['Copycat', 'Struggle'].includes(n)) return b._fail(u); const r = b.data.move(n); b._useMove(u, r, null, { nested: true }); return true; });
    S('sleeptalk', 'self', (b, u) => {
        if (u.status !== 'slp') return b._fail(u);
        const opts = u.moves.filter((m) => !['Sleep Talk', 'Copycat', 'Instruct', 'Mirror Move'].includes(m.name) && !b.moveInfo(m.rec).eff.charge);
        if (!opts.length) return b._fail(u);
        const m = opts[b.random(opts.length, 'Sleep Talk move')]; b._useMove(u, m.rec, null, { nested: true }); return true;
    });
    S('stockpile', 'self', (b, u) => {
        const n = u.volatiles.stockpile || 0; if (n >= 3) return b._fail(u);
        u.volatiles.stockpile = n + 1; const sb = (u.volatiles.stockpileBoosts = u.volatiles.stockpileBoosts || { def: 0, spd: 0 });
        b.addLog('volatile', u.name + ' stockpiled ' + (n + 1) + '!');
        const d0 = u.boosts.def, s0 = u.boosts.spd; b.boost(u, { def: 1, spd: 1 }, u, 'Stockpile');
        sb.def += u.boosts.def - d0; sb.spd += u.boosts.spd - s0; return true;
    });
    const endStockpile = (b, u) => { const sb = u.volatiles.stockpileBoosts; delete u.volatiles.stockpile; delete u.volatiles.stockpileBoosts; if (sb && (sb.def || sb.spd)) { b.boost(u, { def: -sb.def, spd: -sb.spd }, u, 'Stockpile ended', { noTriggers: true }); } };
    S('swallow', 'self', (b, u) => {
        const n = u.volatiles.stockpile; if (!n) return b._fail(u);
        const frac = [0.25, 0.5, 1][n - 1];
        const healed = b.heal(u, Math.max(1, Math.floor(u.maxHp * frac)), u.name + ' swallowed and regained health!');
        endStockpile(b, u);
        if (!healed) return b._fail(u, 'But it failed! (HP is full or healing is blocked)');
        return true;
    });
    BEFORE.spitup = (b, u) => (u.volatiles.stockpile ? null : 'But it failed!');
    POWER.spitup = (b, u) => 100 * (u.volatiles.stockpile || 1);
    POST.spitup = (b, u) => { if (u.volatiles.stockpile) endStockpile(b, u); };

    S('curse', 'self', (b, u, t) => {
        if (!b.hasType(u, 'Ghost')) { b.boost(u, { atk: 1, def: 1, spe: -1 }, u, 'Curse'); return true; }
        if (t === u || t.volatiles.cursed) return b._fail(u);
        b.damage(u, Math.max(1, Math.floor(u.maxHp / 2)), u.name + ' cut its own HP and laid a curse on ' + t.name + '!'); t.volatiles.cursed = true; return true;
    });
    S('magneticflux', 'allySide', (b, u) => { const list = [u, b.allyOf(u)].filter((m) => m && ['plus', 'minus'].includes(b.abilityKey(m))); if (!list.length) return b._fail(u); list.forEach((m) => b.boost(m, { def: 1, spd: 1 }, u, 'Magnetic Flux')); return true; });

    // ------------------------------------------------------------------ damaging moves: after a hit
    const removeScreens = (b, user, t) => { const c = b.sides[t.side].cond; SCREENS.forEach((k) => { if (c[k]) { delete c[k]; b.addLog('field', k + ' was shattered on ' + b.sides[t.side].name + "'s side!"); } }); };
    AFTER_HIT.brickbreak = (b, u, t, i, o) => { if (!o.hitSub) removeScreens(b, u, t); };
    AFTER_HIT.psychicfangs = AFTER_HIT.brickbreak;
    AFTER_HIT.ragingbull = AFTER_HIT.brickbreak;
    AFTER_HIT.knockoff = (b, u, t, i, o) => { if (o.hitSub || t.fainted || !t.item || t.itemConsumed) return; if (b.data.megaStones.has(b.itemKey(t))) return; const it = b.takeItem(t, u); if (it) b.addLog('item', u.name + ' knocked off ' + t.name + "'s " + it + '!'); };
    const thief = (b, u, t, i, o) => { if (o.hitSub || u.fainted || u.item || !t.item || t.itemConsumed) return; const it = b.takeItem(t, u); if (it) { u.item = it; u.itemConsumed = false; b.addLog('item', u.name + ' stole ' + t.name + "'s " + it + '!'); } };
    AFTER_HIT.thief = thief; AFTER_HIT.covet = thief;
    AFTER_HIT.icespinner = (b) => { if (b.field.terrain) { b.field.terrain = null; b.field.terrainTurns = 0; b.addLog('field', 'The terrain disappeared.'); } };
    AFTER_HIT.rapidspin = (b, u) => { const c = b.sides[u.side].cond; ['stealthRock', 'spikes', 'toxicSpikes', 'stickyWeb'].forEach((k) => { delete c[k]; }); delete u.volatiles.leechSeed; delete u.volatiles.partialTrap; b.addLog('field', u.name + ' blew away hazards and bindings!'); };
    AFTER_HIT.smackdown = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted) { t.volatiles.smackedDown = true; delete t.volatiles.magnetRise; b.addLog('volatile', t.name + ' fell straight down!'); } };
    AFTER_HIT.throatchop = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted) { t.volatiles.throatChop = { turns: 2 }; b.addLog('volatile', t.name + ' can no longer use sound-based moves!'); } };
    AFTER_HIT.clearsmog = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted) { Object.keys(t.boosts).forEach((k) => { t.boosts[k] = 0; }); b.addLog('boost', t.name + "'s stat changes were removed!"); } };
    AFTER_HIT.sparklingaria = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted && t.status === 'brn') b.cureStatus(t, t.name + "'s burn was healed!"); };
    AFTER_HIT.burnup = (b, u) => { if (u.types.includes('Fire') && !u.terastallized) { u.types = u.types.filter((x) => x !== 'Fire'); b.addLog('volatile', u.name + ' burned itself out!'); } };
    AFTER_HIT.doubleshock = (b, u) => { if (u.types.includes('Electric') && !u.terastallized) { u.types = u.types.filter((x) => x !== 'Electric'); b.addLog('volatile', u.name + ' used up all its electricity!'); } };
    AFTER_HIT.ceaselessedge = (b, u, t, i, o) => { if (o.hitSub) return; const c = b.sides[t.side].cond; if ((c.spikes || 0) < 3) { c.spikes = (c.spikes || 0) + 1; b.addLog('field', 'Spikes were scattered on the ground!'); } };
    AFTER_HIT.stoneaxe = (b, u, t, i, o) => { if (o.hitSub) return; const c = b.sides[t.side].cond; if (!c.stealthRock) { c.stealthRock = true; b.addLog('field', 'Pointed stones float in the air!'); } };
    const shackle = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted && !t.volatiles.trapped) { t.volatiles.trapped = { source: u }; b.addLog('volatile', t.name + ' can no longer escape!'); } };
    AFTER_HIT.spiritshackle = shackle;
    AFTER_HIT.jawlock = (b, u, t, i, o) => { shackle(b, u, t, i, o); if (!o.hitSub && !u.volatiles.trapped) u.volatiles.trapped = { source: t }; };

    // ------------------------------------------------------------------ damaging moves: requirements
    BEFORE.suckerpunch = (b, u) => { const foes = b.foesOf(u); const ok = b.queue.some((a) => a.type === 'move' && foes.includes(a.mon) && !b.moveInfo(a.rec).isStatus); return ok ? null : 'But it failed!'; };
    BEFORE.focuspunch = (b, u) => (u.damagedTurn === b.turn ? u.name + ' lost its focus and could not move!' : null);
    BEFORE.lastresort = (b, u) => { const others = u.moves.filter((m) => m.name !== 'Last Resort'); const used = u.usedMoves || new Set(); return others.length && others.every((m) => used.has(m.name)) ? null : 'But it failed!'; };
    BEFORE.belch = (b, u) => (u.ateBerry ? null : 'But it failed!');
    BEFORE.doubleshock = (b, u) => (b.hasType(u, 'Electric') ? null : 'But it failed!');
    BEFORE.burnup = (b, u) => (b.hasType(u, 'Fire') ? null : 'But it failed!');

    // ------------------------------------------------------------------ after the move
    const recharge = (b, u, i, anyHit) => { if (anyHit && !u.fainted) u.volatiles.forced = { kind: 'recharge', move: i.rec.name }; };
    ['hyperbeam', 'gigaimpact', 'blastburn', 'frenzyplant', 'hydrocannon', 'rockwrecker', 'meteorassault'].forEach((k) => { POST[k] = recharge; });
    const rampage = (b, u, i, anyHit, ctx) => {
        if (u.fainted) return;
        const f = u.volatiles.forced;
        if (!anyHit) { if (f && f.kind === 'rampage') delete u.volatiles.forced; return; }
        if (!f || f.kind !== 'rampage') { u.volatiles.forced = { kind: 'rampage', move: i.rec.name, turns: 1 + b.random(2, 'rampage length (2-3 turns)'), target: ctx.target || null }; return; }
        f.turns--;
        if (f.turns <= 0) { delete u.volatiles.forced; b.addLog('volatile', u.name + ' became fatigued!'); b._applyConfusion(u, u, false); }
    };
    ['outrage', 'thrash', 'petaldance', 'ragingfury'].forEach((k) => { POST[k] = rampage; });



    // ------------------------------------------------------------------ previously unimplemented status moves
    const NO_TYPE_CHANGE_ABILITIES = new Set(['multitype', 'rkssystem']);
    S('transform', 'normal', (b, u, t) => (b.transformInto(u, t) ? true : b._fail(u)));
    S('conversion2', 'normal', (b, u, t) => {
        const last = t.lastMove && t.lastMove !== 'Struggle' ? b.data.move(t.lastMove) : null;
        if (!last || !last.type) return b._fail(u);
        const TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
        const opts = TYPES.filter((x) => !u.types.includes(x) && b.env.BC.getTypeModifier(last.type, [x]) < 1);
        if (!opts.length || u.terastallized) return b._fail(u);
        const ty = opts[b.random(opts.length, 'Conversion 2 type')]; u.types = [ty]; u.addedType = null;
        b.addLog('volatile', u.name + ' became ' + ty + ' type!'); return true;
    });
    S('electrify', 'normal', (b, u, t) => { if (t.movedThisTurn) return b._fail(u); t.volatiles.electrify = true; b.addLog('volatile', t.name + "'s moves have been electrified!"); return true; });
    const UNSIMPLE = new Set(['simple', 'truant', 'multitype', 'stancechange', 'schooling', 'comatose', 'shieldsdown', 'disguise', 'rkssystem', 'battlebond', 'powerconstruct', 'iceface', 'gulpmissile', 'zenmode', 'commander', 'zerotohero', 'hungerswitch']);
    S('simplebeam', 'normal', (b, u, t) => {
        const k = b.abilityKey(t); if (k === 'simple' || UNSIMPLE.has(k)) return b._fail(u);
        t.ability = 'Simple'; t.abilitySuppressed = false; b.addLog('ability', t.name + ' acquired Simple!'); return true;
    });
    const addType = (ty) => (b, u, t) => {
        if (t.terastallized || b.hasType(t, ty)) return b._fail(u);
        t.addedType = ty; b.addLog('volatile', t.name + ' had the ' + ty + ' type added to its typing!'); return true;
    };
    S('forestscurse', 'normal', addType('Grass')); S('trickortreat', 'normal', addType('Ghost'));
    S('magicpowder', 'normal', (b, u, t) => {
        if (t.terastallized || (t.types.length === 1 && t.types[0] === 'Psychic' && !t.addedType)) return b._fail(u);
        t.types = ['Psychic']; t.addedType = null; b.addLog('volatile', t.name + ' transformed into the Psychic type!'); return true;
    });
    S('octolock', 'normal', (b, u, t) => {
        if (t.volatiles.octolock || b.hasType(t, 'Ghost')) return b._fail(u);
        t.volatiles.octolock = { source: u }; t.volatiles.trapped = { source: u }; b.addLog('volatile', t.name + ' can no longer escape because of Octolock!'); return true;
    });
    S('courtchange', 'field', (b) => {
        const KEYS = ['stealthRock', 'spikes', 'toxicSpikes', 'stickyWeb', 'reflect', 'lightScreen', 'auroraVeil', 'tailwind', 'safeguard'];
        const a = b.sides[0].cond, c = b.sides[1].cond;
        KEYS.forEach((k) => { const x = a[k], y = c[k]; if (y === undefined) delete a[k]; else a[k] = y; if (x === undefined) delete c[k]; else c[k] = x; });
        b.addLog('field', 'The side conditions of both sides were swapped!'); return true;
    });
    const NO_COPY = () => require_abilities().NO_COPY;
    let _ab = null; const require_abilities = () => _ab || (_ab = (typeof module === 'object' && module.exports ? require('./abilities.js') : root.Sim.Abilities));
    S('doodle', 'normal', (b, u, t) => {
        const k = b.abilityKey(t); if (!t.ability || NO_COPY().has(k)) return b._fail(u);
        [u, b.allyOf(u)].filter(Boolean).forEach((m) => { if (!NO_COPY().has(b.abilityKey(m))) { m.ability = t.ability; m.abilitySuppressed = false; } });
        b.addLog('ability', 'The ability of ' + u.name + ' and its ally became ' + t.ability + '!'); return true;
    });
    S('dragoncheer', 'adjacentAlly', (b, u, t) => {
        if (t === u || t.volatiles.dragonCheer) return b._fail(u);
        t.volatiles.dragonCheer = true; t.critStage = Math.min(3, t.critStage + (b.hasType(t, 'Dragon') ? 2 : 1)); b.addLog('volatile', t.name + ' is getting pumped!'); return true;
    });
    S('teatime', 'field', (b) => {
        const eaters = b.allActive().filter((m) => m.item && !m.itemConsumed && /Berry$/.test(m.item) && !m.itemSuppressed);
        if (!eaters.length) return b._fail(b.currentActor || b.allActive()[0]);
        eaters.forEach((m) => { const it = m.item; b.consumeItem(m, 'eaten'); b.eatBerryNow(m, it); });
        return true;
    });
    S('revivalblessing', 'self', (b, u) => {
        const dead = b.sides[u.side].bring.filter((m) => m.fainted);
        if (!dead.length) return b._fail(u);
        const m = dead[0]; // the simulator does not prompt for a choice: the first fainted party member (in bring order) is revived
        m.fainted = false; m.hp = Math.max(1, Math.floor(m.maxHp / 2)); m.status = null; m.statusTurns = 0; m.toxicN = 0;
        b.addLog('heal', m.name + ' was revived and is ready to fight again! (' + m.hp + '/' + m.maxHp + ' HP)'); return true;
    });
    S('healblock', 'normal', (b, u, t) => { if (t.volatiles.healBlock) return b._fail(u); t.volatiles.healBlock = { turns: 5 }; b.addLog('volatile', t.name + ' was prevented from healing!'); return true; });
    S('acupressure', 'self', (b, u) => {
        const ks = ['atk', 'def', 'spa', 'spd', 'spe', 'acc', 'eva'].filter((k) => u.boosts[k] < 6); if (!ks.length) return b._fail(u);
        const k = ks[b.random(ks.length, 'Acupressure stat')]; b.boost(u, { [k]: 2 }, u, 'Acupressure'); return true;
    });

    // ------------------------------------------------------------------ damaging moves: power / hits decided by the engine
    const doubled = (cond) => (b, u, t, i, c) => (cond(b, u, t, i, c) ? (i.rec.power || 0) * 2 : null);
    POWER.assurance = doubled((b, u, t) => t.damagedTurn === b.turn);
    POWER.payback = doubled((b, u, t) => t.movedThisTurn);
    POWER.avalanche = doubled((b, u) => u.damagedTurn === b.turn); POWER.revenge = POWER.avalanche;
    POWER.stompingtantrum = doubled((b, u) => u.prevMoveFailed); POWER.temperflare = POWER.stompingtantrum;
    POWER.bittermalice = doubled((b, u, t) => !!t.status);
    POWER.ficklebeam = (b, u, t, i, c) => { if (c.hitIndex > 0 && u.volatiles._fickle) return u.volatiles._fickle; const dbl = b.randomChance(3, 10, 'Fickle Beam doubles its power'); if (dbl) b.addLog('hit', "Fickle Beam's power doubled!"); u.volatiles._fickle = dbl ? i.rec.power * 2 : i.rec.power; return u.volatiles._fickle; };
    const aliveParty = (b, u) => b.sides[u.side].bring.filter((m) => m === u || (!m.fainted && !m.status));
    HITS.beatup = (b, u) => aliveParty(b, u).length;
    POWER.beatup = (b, u, t, i, c) => { const m = aliveParty(b, u)[c.hitIndex || 0]; return 5 + Math.floor(((m && m.baseRec.Attack) || 50) / 10); };
    BEFORE.round = (b, u) => { u.volatiles.roundBoost = b.roundTurn === b.turn; b.roundTurn = b.turn; b.queue.filter((a) => a.type === 'move' && a.mon !== u && a.rec && a.rec.name === 'Round').forEach((a) => { a.forcedPriority = 99; }); return null; };
    DELAYED.futuresight = true; DELAYED.doomdesire = true;

    // Fling: power and effect by held item
    const FLING_POWER = { ironball: 130, hardstone: 100, rarebone: 100, stickybarb: 80, assaultvest: 80, razorclaw: 80, rockyhelmet: 60, poisonbarb: 70, eviolite: 40, ...{} };
    ['choiceband', 'choicescarf', 'choicespecs', 'leftovers', 'focussash', 'airballoon', 'whiteherb', 'mentalherb', 'mirrorherb', 'powerherb', 'adrenalineorb', 'clearamulet'].forEach((k) => { FLING_POWER[k] = 10; });
    const flingable = (b, u) => { const k = b.itemKey(u); return k && !b.data.megaStones.has(k) && !['boosterenergy', 'abilityshield', 'rustedsword', 'rustedshield'].includes(k); };
    BEFORE.fling = (b, u) => {
        if (!flingable(b, u)) return 'But it failed!';
        const k = b.itemKey(u); const power = FLING_POWER[k] || (/berry$/.test(k) ? 10 : 30);
        u.volatiles.flingItem = { item: u.item, key: k, power }; b.consumeItem(u, 'flung'); return null;
    };
    POWER.fling = (b, u) => (u.volatiles.flingItem ? u.volatiles.flingItem.power : 30);
    AFTER_HIT.fling = (b, u, t, i, o) => {
        const f = u.volatiles.flingItem; delete u.volatiles.flingItem; if (!f || o.hitSub || t.fainted) return;
        if (f.key === 'lightball') b.setStatus(t, 'par', u, 'Fling', { quiet: true });
        else if (f.key === 'flameorb') b.setStatus(t, 'brn', u, 'Fling', { quiet: true });
        else if (f.key === 'toxicorb') b.setStatus(t, 'tox', u, 'Fling', { quiet: true });
        else if (f.key === 'poisonbarb') b.setStatus(t, 'psn', u, 'Fling', { quiet: true });
        else if (['kingsrock', 'razorfang'].includes(f.key)) { if (!t.movedThisTurn) t.volatiles.flinch = true; }
        else if (f.key === 'mentalherb') { ['infatuation', 'taunt', 'encore', 'torment', 'disable'].forEach((x) => { delete t.volatiles[x]; }); }
        else if (f.key === 'whiteherb') { Object.keys(t.boosts).forEach((x) => { if (t.boosts[x] < 0) t.boosts[x] = 0; }); }
        else if (/berry$/.test(f.key)) { b.addLog('item', t.name + ' ate the flung ' + f.item + '!'); b.eatBerryNow(t, f.item); }
    };
    const stealBerry = (b, u, t, i, o) => {
        if (o.hitSub || t.fainted || !t.item || t.itemConsumed || !/Berry$/.test(t.item) || b.abilityKey(t) === 'stickyhold') return;
        const it = t.item; t.item = ''; t.itemConsumed = false; b.addLog('item', u.name + ' stole and ate ' + t.name + "'s " + it + '!');
        if (b.canEatBerry(u)) { u.ateBerry = true; b.eatBerryNow(u, it); }
    };
    AFTER_HIT.bugbite = stealBerry; AFTER_HIT.pluck = stealBerry;

    // ------------------------------------------------------------------ new-generation extras
    AFTER_HIT.saltcure = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted && !t.volatiles.saltCure) { t.volatiles.saltCure = true; b.addLog('volatile', t.name + ' is being salt cured!'); } };
    AFTER_HIT.syrupbomb = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted && !t.volatiles.syrupy) { t.volatiles.syrupy = { turns: 3, source: u }; b.addLog('volatile', t.name + ' got covered in sticky syrup!'); } };
    AFTER_HIT.psychicnoise = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted) { t.volatiles.healBlock = { turns: 2 }; b.addLog('volatile', t.name + ' was prevented from healing!'); } };
    POST.glaiverush = (b, u, i, anyHit) => { if (!u.fainted) { u.volatiles.glaiveRush = true; b.addLog('volatile', u.name + ' is wide open!'); } };
    AFTER_HIT.orderup = (b, u) => {
        if (u.fainted || !u.volatiles.commanded) return;
        const tat = b.allActive().find((m) => m.volatiles.commanding === u.uid); if (!tat) return;
        const f = /Droopy/i.test(tat.baseRec.Name) ? { def: 1 } : /Stretchy/i.test(tat.baseRec.Name) ? { spe: 1 } : { atk: 1 };
        b.boost(u, f, u, 'Order Up');
    };
    AFTER_HIT.snipeshot = (b, u) => { const c = b.sides[u.side].cond; if (!c.reflect) { c.reflect = b.itemKey(u) === 'lightclay' ? 8 : 5; b.addLog('field', 'Reflect raised ' + b.sideName(u.side) + "'s Defense!"); } }; // as the data text says
    POST.uproar = (b, u, i, anyHit, ctx) => {
        if (u.fainted) return; const f = u.volatiles.forced;
        if (!anyHit) { if (f && f.kind === 'rampage') delete u.volatiles.forced; delete u.volatiles.uproar; return; }
        if (!f || f.kind !== 'rampage') {
            u.volatiles.forced = { kind: 'rampage', move: i.rec.name, turns: 1 + b.random(4, 'Uproar length (2-5 turns)'), target: ctx.target || null }; u.volatiles.uproar = { turns: 5 };
            b.addLog('volatile', u.name + ' caused an uproar!'); b.allActive().forEach((m) => { if (m.status === 'slp') b.cureStatus(m, m.name + ' woke up in the uproar!'); }); return;
        }
        f.turns--; if (f.turns <= 0) { delete u.volatiles.forced; delete u.volatiles.uproar; b.addLog('volatile', u.name + ' calmed down.'); }
    };

    // rules that live elsewhere (calc rule, engine hook or plain data) - registered so they count as implemented
    ['hardpress', 'flyingpress', 'jetpunch'].forEach((k) => CALC.add(k)); // BattleCalc (variable power / dual type) and moves.json priority
    POST.beakblast = () => {};      // the heating-up flag is set at turn start and the burn is applied in engine _runHitHooks
    POST.gigatonhammer = () => {};  // the "not twice in a row" rule is in engine _moveRestriction

    // handled by the bridge adjusters (BattleCalc has no table for them): see calc-bridge.js adjust()
    ['venoshock'].forEach((k) => CALC.add(k));
    return { IMPL, AFTER_HIT, BEFORE, POST, CALC, UNIMPL, POWER, HITS, DELAYED };
});
