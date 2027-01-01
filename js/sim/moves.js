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
    const SCREEN_NAMES = { reflect: 'Reflect', lightScreen: 'Light Screen', auroraVeil: 'Aurora Veil' };
    const stage = (b, m, ks) => ks.reduce((o, k) => { o[k] = m.boosts[k]; return o; }, {});

    // Damaging moves whose special rule lives in BattleCalc (verified one by one in tests/sim/moves.test.js)
    const CALC = new Set(('facade,grassknot,lowkick,heavyslam,heatcrash,weatherball,hex,flail,reversal,gyroball,electroball,eruption,waterspout,storedpower,powertrip,bodypress,psyshock,foulplay,freezedry,' +
        'darkestlariat,sacredsword,crushgrip,ragefist,lastrespects,acrobatics,bulletseed,doublehit,pinmissile,tailslap,iciclespear,rockblast,bonerush,watershuriken,twinbeam,dragondarts,aerialace,aurasphere,smartstrike,' +
        'shadowpunch,kowtowcleave,petalblizzard,boomburst,earthquake,surf,knockoff').split(','));

    // ------------------------------------------------------------------ status moves
    S('haze', 'field', (b) => { b.allActive().forEach((m) => { Object.keys(m.boosts).forEach((k) => { m.boosts[k] = 0; }); m.critStage = 0; }); b.addLog('field', 'All stat changes were eliminated!'); return true; });
    S('gastroacid', 'normal', (b, u, t) => { const k = b.abilityKey(t); if (['multitype', 'stancechange', 'schooling', 'comatose', 'shieldsdown', 'rkssystem', 'powerconstruct', 'zerotohero', 'terashift', 'teraformzero', 'battlebond', 'disguise', 'iceface', 'gulpmissile', 'hungerswitch', 'zenmode', 'embodyaspect'].includes(k) || t.abilitySuppressed) return b._fail(u); t.abilitySuppressed = true; b.addLog('ability', t.name + "'s ability was suppressed!"); return true; });
    S('painsplit', 'normal', (b, u, t) => { const avg = Math.floor((u.hp + t.hp) / 2); u.hp = Math.min(u.maxHp, avg); t.hp = Math.min(t.maxHp, avg); b.addLog('heal', 'The battlers shared their pain! (' + u.hp + ' / ' + t.hp + ')'); return true; });
    S('spite', 'normal', (b, u, t) => { const mv = t.lastMove && t.moves.find((m) => m.name === t.lastMove); if (!mv || mv.pp <= 0) return b._fail(u); mv.pp = Math.max(0, mv.pp - 4); b.addLog('volatile', t.name + "'s " + mv.name + ' lost PP!'); return true; });
    const swapItems = (b, u, t) => {
        if ((!u.item || u.itemConsumed) && (!t.item || t.itemConsumed)) return b._fail(u);
        if (b.abilityKey(t) === 'stickyhold' || (b.isOgerponMask && (b.isOgerponMask(u, u.item) || b.isOgerponMask(t, t.item))) || (t.item && /ite( [XYZ])?$/.test(t.item) && b.data.megaStones.has(t.item.toLowerCase().replace(/[^a-z0-9]/g, '')))) return b._fail(u);
        const a = u.itemConsumed ? '' : u.item, c = t.itemConsumed ? '' : t.item;
        u.item = c; t.item = a; u.itemConsumed = false; t.itemConsumed = false; delete u.volatiles.choiceLock; delete t.volatiles.choiceLock;
        b.addLog('item', u.name + ' and ' + t.name + ' swapped items!'); return true;
    };
    S('trick', 'normal', swapItems); S('switcheroo', 'normal', swapItems);
    S('skillswap', 'normal', (b, u, t) => { if (b.abilityKey(u) === 'embodyaspect' || b.abilityKey(t) === 'embodyaspect') return b._fail(u); const x = u.ability; u.ability = t.ability; t.ability = x; b.addLog('ability', u.name + ' and ' + t.name + ' swapped abilities!'); b._onGainAbility(u); b._onGainAbility(t); return true; });
    S('roleplay', 'normal', (b, u, t) => { if (b.abilityKey(u) === 'embodyaspect' || b.abilityKey(t) === 'embodyaspect') return b._fail(u); u.ability = t.ability; b.addLog('ability', u.name + ' copied ' + t.name + "'s " + t.ability + '!'); b._onGainAbility(u); return true; });
    S('entrainment', 'normal', (b, u, t) => { if (b.abilityKey(u) === 'embodyaspect' || b.abilityKey(t) === 'embodyaspect') return b._fail(u); t.ability = u.ability; b.addLog('ability', t.name + ' acquired ' + u.ability + '!'); b._onGainAbility(t); return true; });
    S('worryseed', 'normal', (b, u, t) => { if (b.abilityKey(t) === 'embodyaspect') return b._fail(u); t.ability = 'Insomnia'; if (t.status === 'slp') b.cureStatus(t, t.name + ' woke up!'); b.addLog('ability', t.name + ' acquired Insomnia!'); b._onGainAbility(t); return true; });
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
    S('tidyup', 'self', (b, u) => { b.sides.forEach((s) => { ['stealthRock', 'spikes', 'toxicSpikes', 'stickyWeb'].forEach((k) => { delete s.cond[k]; }); }); b.allActive().forEach((m) => { delete m.volatiles.substitute; }); b.addLog('field', 'Hazards and substitutes were cleared!', { clearAllHazards: true }); b.boost(u, { atk: 1, spe: 1 }, u, 'Tidy Up'); return true; });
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
    const removeScreens = (b, user, t) => { const c = b.sides[t.side].cond; SCREENS.forEach((k) => { if (c[k]) { delete c[k]; b.addLog('field', SCREEN_NAMES[k] + ' was shattered on ' + b.sides[t.side].name + "'s side!", { side: t.side, cond: k, removed: true }); } }); };
    AFTER_HIT.brickbreak = (b, u, t, i, o) => { if (!o.hitSub) removeScreens(b, u, t); };
    AFTER_HIT.psychicfangs = AFTER_HIT.brickbreak;
    AFTER_HIT.ragingbull = AFTER_HIT.brickbreak;
    AFTER_HIT.knockoff = (b, u, t, i, o) => { if (o.hitSub || t.fainted || !t.item || t.itemConsumed) return; if (b.data.megaStones.has(b.itemKey(t))) return; const it = b.takeItem(t, u); if (it) b.addLog('item', u.name + ' knocked off ' + t.name + "'s " + it + '!', { mon: t.uid, item: it }); };
    const thief = (b, u, t, i, o) => { if (o.hitSub || u.fainted || u.item || !t.item || t.itemConsumed) return; const it = b.takeItem(t, u); if (it) { u.item = it; u.itemConsumed = false; b.addLog('item', u.name + ' stole ' + t.name + "'s " + it + '!'); } };
    AFTER_HIT.thief = thief; AFTER_HIT.covet = thief;
    AFTER_HIT.icespinner = (b) => { if (b.field.terrain) { b.field.terrain = null; b.field.terrainTurns = 0; b.addLog('field', 'The terrain disappeared.'); } };
    AFTER_HIT.rapidspin = (b, u) => { const c = b.sides[u.side].cond; ['stealthRock', 'spikes', 'toxicSpikes', 'stickyWeb'].forEach((k) => { delete c[k]; }); delete u.volatiles.leechSeed; delete u.volatiles.partialTrap; b.addLog('field', u.name + ' blew away hazards and bindings!', { side: u.side, clearHazards: true }); };
    AFTER_HIT.smackdown = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted) { t.volatiles.smackedDown = true; delete t.volatiles.magnetRise; b.addLog('volatile', t.name + ' fell straight down!'); } };
    AFTER_HIT.throatchop = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted) { t.volatiles.throatChop = { turns: 2 }; b.addLog('volatile', t.name + ' can no longer use sound-based moves!'); } };
    AFTER_HIT.clearsmog = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted) { Object.keys(t.boosts).forEach((k) => { t.boosts[k] = 0; }); b.addLog('boost', t.name + "'s stat changes were removed!"); } };
    AFTER_HIT.sparklingaria = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted && t.status === 'brn') b.cureStatus(t, t.name + "'s burn was healed!"); };
    AFTER_HIT.burnup = (b, u) => { if (u.types.includes('Fire') && !u.terastallized) { u.types = u.types.filter((x) => x !== 'Fire'); b.addLog('volatile', u.name + ' burned itself out!'); } };
    AFTER_HIT.doubleshock = (b, u) => { if (u.types.includes('Electric') && !u.terastallized) { u.types = u.types.filter((x) => x !== 'Electric'); b.addLog('volatile', u.name + ' used up all its electricity!'); } };
    AFTER_HIT.ceaselessedge = (b, u, t, i, o) => { if (o.hitSub) return; const c = b.sides[t.side].cond; if ((c.spikes || 0) < 3) { c.spikes = (c.spikes || 0) + 1; b.addLog('field', 'Spikes were scattered on the ground!', { side: t.side, cond: 'spikes', layers: c.spikes }); } };
    AFTER_HIT.stoneaxe = (b, u, t, i, o) => { if (o.hitSub) return; const c = b.sides[t.side].cond; if (!c.stealthRock) { c.stealthRock = true; b.addLog('field', 'Pointed stones float in the air!', { side: t.side, cond: 'stealthRock', layers: true }); } };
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
        t.ability = 'Simple'; t.abilitySuppressed = false; b.addLog('ability', t.name + ' acquired Simple!'); b._onGainAbility(t); return true;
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
        const got = [];
        [u, b.allyOf(u)].filter(Boolean).forEach((m) => { if (!NO_COPY().has(b.abilityKey(m))) { m.ability = t.ability; m.abilitySuppressed = false; got.push(m); } });
        b.addLog('ability', 'The ability of ' + u.name + ' and its ally became ' + t.ability + '!');
        got.forEach((m) => b._onGainAbility(m));
        return true;
    });
    S('dragoncheer', 'adjacentAlly', (b, u, t) => {
        if (t === u || t.volatiles.dragonCheer) return b._fail(u);
        t.volatiles.dragonCheer = true; t.critStage = Math.min(3, t.critStage + (b.hasType(t, 'Dragon') ? 2 : 1)); b.addLog('volatile', t.name + ' is getting pumped!'); return true;
    });
    S('teatime', 'field', (b) => {
        const eaters = b.allActive().filter((m) => m.item && !m.itemConsumed && /Berry$/.test(m.item) && !m.itemSuppressed);
        if (!eaters.length) return b._fail(b.currentActor || b.allActive()[0]);
        eaters.forEach((m) => { const it = m.item; b.consumeItem(m, 'eaten'); b.eatBerryNow(m, it, true); });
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
        else if (/berry$/.test(f.key)) { b.addLog('item', t.name + ' ate the flung ' + f.item + '!', { mon: t.uid, berry: f.item }); b.eatBerryNow(t, f.item, true); }
    };
    const stealBerry = (b, u, t, i, o) => {
        if (o.hitSub || t.fainted || !t.item || t.itemConsumed || !/Berry$/.test(t.item) || b.abilityKey(t) === 'stickyhold') return;
        const it = t.item; t.item = ''; t.itemConsumed = false; const eats = b.canEatBerry(u);
        b.addLog('item', u.name + ' stole ' + t.name + "'s " + it + '!', { mon: u.uid, berry: eats ? it : undefined });
        if (eats) { u.ateBerry = true; b.eatBerryNow(u, it, true); }
    };
    AFTER_HIT.bugbite = stealBerry; AFTER_HIT.pluck = stealBerry;

    // ------------------------------------------------------------------ new-generation extras
    AFTER_HIT.saltcure = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted && !t.volatiles.saltCure) { t.volatiles.saltCure = true; b.addLog('volatile', t.name + ' is being salt cured!'); } };
    AFTER_HIT.syrupbomb = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted && !t.volatiles.syrupy) { t.volatiles.syrupy = { turns: 3, source: u }; b.addLog('volatile', t.name + ' got covered in sticky syrup!'); } };
    AFTER_HIT.psychicnoise = (b, u, t, i, o) => { if (!o.hitSub && !t.fainted) { t.volatiles.healBlock = { turns: 2 }; b.addLog('volatile', t.name + ' was prevented from healing!'); } };
    POST.glaiverush = (b, u, i, anyHit) => { if (!u.fainted) { u.volatiles.glaiveRush = true; b.addLog('volatile', u.name + ' is wide open!'); } };
    const ORDER_UP_BOOSTS = {
        tatsugiri: { atk: 1 },
        tatsugiricurly: { atk: 1 },
        tatsugiridroopy: { def: 1 },
        tatsugiristretchy: { spe: 1 }
    };
    AFTER_HIT.orderup = (b, u) => {
        if (u.fainted || !u.volatiles.commanded) return;
        const tat = b.allActive().find((m) => m.volatiles.commanding === u.uid);
        if (!tat || tat.fainted) return;
        const formKey = String(tat.baseRec.Name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const boost = ORDER_UP_BOOSTS[formKey];
        if (boost) b.boost(u, boost, u, 'Order Up');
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
    [
        'venoshock', 'grassyglide', 'expandingforce', 'risingvoltage', 'terrainpulse',
        'lashout', 'poltergeist', 'steelroller', 'eeriespell', 'scorchingsands',
        'mistyexplosion', 'wickedblow', 'surgingstrikes', 'dualwingbeat', 'tripleaxel',
        'dragonenergy', 'glaciallance', 'astralbarrage', 'flipturn', 'plasmafists',
        'scaleshot', 'freezedry', 'facade'
    ].forEach((k) => CALC.add(k));
    // ===================== full-roster pass: remaining moves from moves.json =====================
    const k9 = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const say = (b, t, kind) => { b.addLog(kind || 'volatile', t); return true; };
    const call = (b, u, rec, opts) => { if (!rec) return b._fail(u); b.addLog('move', u.name + ' used ' + rec.name + '!'); b._useMove(u, rec, null, Object.assign({ nested: true }, opts || {})); return true; };
    const UNCALLABLE = new Set('metronome,assist,copycat,mirrormove,mefirst,sketch,mimic,sleeptalk,naturepower,struggle,protect,detect,endure,followme,ragepowder,spotlight,snatch,helpinghand,counter,mirrorcoat,metalburst,comeuppance,focuspunch,shelltrap,beakblast,transform,instruct,chatter,snore,destinybond,trick,switcheroo,thief,covet,bestow,roar,whirlwind,dragontail,circlethrow'.split(','));
    S('metronome', 'self', (b, u) => { const pool = b.data.uniqueMoves.filter((m) => !UNCALLABLE.has(k9(m.name)) && !/^Max |  (Physical|Special)$/.test(m.name) && !(m.pp === 1) && !u.moves.some((x) => x.name === m.name)); return call(b, u, pool[b.random(pool.length, 'Metronome')]); });
    S('assist', 'self', (b, u) => { const pool = []; b.sides[u.side].bring.forEach((m) => { if (m !== u) m.moves.forEach((x) => { if (!UNCALLABLE.has(k9(x.name))) pool.push(x.rec); }); }); return pool.length ? call(b, u, pool[b.random(pool.length, 'Assist')]) : b._fail(u); });
    S('mirrormove', 'normal', (b, u, t) => { const n = t.lastMove; return n && !UNCALLABLE.has(k9(n)) ? call(b, u, b.data.move(n)) : b._fail(u); });
    S('naturepower', 'normal', (b, u, t) => { const n = { electric: 'Thunderbolt', grassy: 'Energy Ball', misty: 'Moonblast', psychic: 'Psychic' }[b.field.terrain] || 'Tri Attack'; const rec = b.data.move(n); if (!rec) return b._fail(u); b._useMove(u, rec, { side: t.side, slot: t.slot }, { nested: true }); return true; });
    S('mefirst', 'normal', (b, u, t) => { const a = b.queue.find((x) => x.type === 'move' && x.mon === t && !b.moveInfo(x.rec).isStatus); if (!a) return b._fail(u); const rec = Object.assign({}, a.rec, { power: a.rec.power ? Math.floor(a.rec.power * 1.5) : a.rec.power }); delete rec._info; b._useMove(u, rec, { side: t.side, slot: t.slot }, { nested: true }); return true; });
    const copyMove = (b, u, t, label, keepPp) => { const n = t.lastMove; const rec = n && b.data.move(n); const i = u.moves.findIndex((m) => m.name === label); if (!rec || i < 0 || UNCALLABLE.has(k9(n)) && n !== 'Protect' || u.moves.some((m) => m.name === n)) return b._fail(u); if (!keepPp) { u.mimicBackup = u.mimicBackup || u.moves; u.moves = u.moves.slice(); } else u.moves = u.moves.slice(); const pp = keepPp ? rec.pp : 5; u.moves[i] = { name: rec.name, rec, pp, maxPp: pp }; return say(b, u.name + ' learned ' + rec.name + '!'); };
    S('mimic', 'normal', (b, u, t) => copyMove(b, u, t, 'Mimic', false));
    S('sketch', 'normal', (b, u, t) => copyMove(b, u, t, 'Sketch', true));
    S('teleport', 'self', (b, u) => { if (!b._benchOf(u.side).length) return b._fail(u); b.selfSwitches.push({ mon: u }); return say(b, u.name + ' teleported away!'); });
    S('mist', 'allySide', (b, u) => { const c = b.sides[u.side].cond; if (c.mist) return b._fail(u); c.mist = 5; return say(b, "The user's team became shrouded in mist!", 'field'); });
    S('luckychant', 'allySide', (b, u) => { const c = b.sides[u.side].cond; if (c.luckyChant) return b._fail(u); c.luckyChant = 5; return say(b, 'The Lucky Chant shields the team from critical hits!', 'field'); });
    const webTrap = (b, u, t) => { if (t.volatiles.trapped) return b._fail(u); t.volatiles.trapped = { source: u }; return say(b, t.name + ' can no longer escape!'); };
    S('spiderweb', 'normal', webTrap);
    const takeAim = (b, u, t) => { u.volatiles.lockOn = { uid: t.uid }; return say(b, u.name + ' took aim at ' + t.name + '!'); };
    S('mindreader', 'normal', takeAim);
    S('nightmare', 'normal', (b, u, t) => { if ((t.status !== 'slp' && b.abilityKey(t) !== 'comatose') || t.volatiles.nightmare) return b._fail(u); t.volatiles.nightmare = true; return say(b, t.name + ' began having a nightmare!'); });
    const identify = (type) => (b, u, t) => { t.volatiles.identified = type; return say(b, t.name + ' was identified!'); };
    S('foresight', 'normal', identify('ghost')); S('odorsleuth', 'normal', identify('ghost')); S('miracleeye', 'normal', identify('dark'));
    S('magiccoat', 'self', (b, u) => { u.volatiles.magicCoat = true; return say(b, u.name + ' shrouded itself with Magic Coat!'); });
    S('snatch', 'self', (b, u) => { u.volatiles.snatch = true; return say(b, u.name + ' waits for a target to make a move!'); });
    S('grudge', 'self', (b, u) => { u.volatiles.grudge = true; return say(b, u.name + ' wants its foe to bear a grudge!'); });
    const cure = (b, m, why) => { if (!m.status || !why.includes(m.status)) return false; b.cureStatus(m, m.name + ' was cured!'); return true; };
    S('refresh', 'self', (b, u) => cure(b, u, ['brn', 'par', 'psn', 'tox']) || b._fail(u));
    S('aromatherapy', 'allySide', (b, u) => { b.sides[u.side].bring.forEach((m) => { if (!m.fainted && m.status) { m.status = null; m.statusTurns = 0; m.toxicN = 0; } }); return say(b, 'A soothing aroma wafted through the area!', 'status'); });
    S('camouflage', 'self', (b, u) => { const t = { electric: 'Electric', grassy: 'Grass', misty: 'Fairy', psychic: 'Psychic' }[b.field.terrain] || 'Normal'; if (u.terastallized) return b._fail(u); u.types = [t]; return say(b, u.name + ' became the ' + t + ' type!'); });
    S('mudsport', 'field', (b) => { b.field.mudSport = 5; return say(b, "Electricity's power was weakened!", 'field'); });
    S('watersport', 'field', (b) => { b.field.waterSport = 5; return say(b, "Fire's power was weakened!", 'field'); });
    S('iondeluge', 'field', (b) => { b.field.ionDeluge = true; return say(b, 'A deluge of ions showers the battlefield!', 'field'); });
    S('happyhour', 'self', (b) => say(b, 'Everyone is caught up in the happy atmosphere! (prize money only)', 'move'));
    S('spotlight', 'normal', (b, u, t) => { t.volatiles.followMe = { order: 0 }; return say(b, t.name + ' became the center of attention!'); });
    S('embargo', 'normal', (b, u, t) => { if (t.volatiles.embargo) return b._fail(u); t.volatiles.embargo = { turns: 5 }; return say(b, t.name + " can't use items anymore!"); });
    S('telekinesis', 'normal', (b, u, t) => { if (t.volatiles.telekinesis || t.volatiles.ingrain || t.volatiles.smackedDown) return b._fail(u); t.volatiles.telekinesis = { turns: 3 }; t.volatiles.magnetRise = { turns: 3 }; return say(b, t.name + ' was hurled into the air!'); });
    S('powder', 'normal', (b, u, t) => { if (b.hasType(t, 'Grass') || b.defAbilityKey(t, u) === 'overcoat' || b.itemKey(t) === 'safetygoggles') return b._fail(u); t.volatiles.powder = true; return say(b, t.name + ' is covered in powder!'); });
    S('psychoshift', 'normal', (b, u, t) => { if (!u.status || t.status || !b.setStatus(t, u.status, u, 'Psycho Shift', { quiet: true })) return b._fail(u); b.cureStatus(u, u.name + ' moved its status to the target!'); return true; });
    S('heartswap', 'normal', (b, u, t) => { const x = Object.assign({}, u.boosts); Object.assign(u.boosts, t.boosts); Object.assign(t.boosts, x); return say(b, u.name + ' switched stat changes with ' + t.name + '!', 'boost'); });
    S('bestow', 'normal', (b, u, t) => { if (!u.item || u.itemConsumed || (t.item && !t.itemConsumed)) return b._fail(u); t.item = u.item; t.itemConsumed = false; u.item = ''; return say(b, t.name + ' received ' + t.item + ' from ' + u.name + '!', 'item'); });
    S('powershift', 'self', (b, u) => { const x = u.stats.atk; u.stats.atk = u.stats.def; u.stats.def = x; const y = u.stats.spa; u.stats.spa = u.stats.spd; u.stats.spd = y; return say(b, u.name + ' swapped its offensive and defensive stats!'); });
    S('laserfocus', 'self', (b, u) => { u.volatiles.laserFocus = 2; return say(b, u.name + ' concentrated intensely!'); });
    const groupBoost = (pick, ch, label) => (b, u) => { const who = b.allActive().filter((m) => pick(b, u, m)); if (!who.length) return b._fail(u); who.forEach((m) => b.boost(m, ch, u, label)); return true; };
    S('gearup', 'self', groupBoost((b, u, m) => m.side === u.side && ['plus', 'minus'].includes(b.abilityKey(m)), { atk: 1, spa: 1 }, 'Gear Up'));
    S('rototiller', 'field', groupBoost((b, u, m) => b.hasType(m, 'Grass') && b.isGrounded(m), { atk: 1, spa: 1 }, 'Rototiller'));
    S('flowershield', 'field', groupBoost((b, u, m) => b.hasType(m, 'Grass'), { def: 1 }, 'Flower Shield'));

    // ---------------- variable power
    const pos = (m) => Object.values(m.boosts).reduce((a, v) => a + Math.max(0, v), 0);
    POWER.return = () => 102; POWER.frustration = () => 1;
    POWER.magnitude = (b, u, t, info, ctx) => { if (ctx.magnitude) return ctx.magnitude; const r = b.random(100, 'Magnitude'); const i = [5, 15, 35, 65, 85, 95, 100].findIndex((x) => r < x); b.addLog('move', 'Magnitude ' + (4 + i) + '!'); ctx.magnitude = [10, 30, 50, 70, 90, 110, 150][i]; return ctx.magnitude; };
    POWER.trumpcard = (b, u) => { const m = u.moves.find((x) => x.name === 'Trump Card'); return [200, 80, 60, 50, 40][Math.min(4, m ? m.pp : 4)]; };
    POWER.punishment = (b, u, t) => Math.min(200, 60 + 20 * pos(t));
    POWER.smellingsalts = (b, u, t) => (t.status === 'par' ? 140 : 70);
    POWER.wakeupslap = (b, u, t) => (t.status === 'slp' || b.abilityKey(t) === 'comatose' ? 140 : 70);
    AFTER_HIT.smellingsalts = (b, u, t) => { if (!t.fainted && t.status === 'par') b.cureStatus(t, t.name + ' was cured of paralysis!'); };
    AFTER_HIT.wakeupslap = (b, u, t) => { if (!t.fainted && t.status === 'slp') b.cureStatus(t, t.name + ' woke up!'); };
    const airborne = (t) => t.volatiles.invulnerable && /fly|bounce|sky/i.test(String(t.volatiles.invulnerable.move || t.volatiles.invulnerable));
    POWER.gust = (b, u, t) => (airborne(t) ? 80 : 40); POWER.twister = POWER.gust;
    POWER.echoedvoice = (b) => { const e = b.field.echo || { turn: -9, n: 0 }; if (e.turn !== b.turn) b.field.echo = { turn: b.turn, n: e.turn === b.turn - 1 ? Math.min(5, e.n + 1) : 1 }; return 40 * b.field.echo.n; };
    const chain = (key, max) => (b, u, base) => { const c = u.volatiles.chain; const n = c && c.key === key && c.turn === b.turn - 1 ? c.n : 0; u.volatiles.chain = { key, turn: b.turn, n: Math.min(max, n + 1) }; return Math.min(160, base * 2 ** n); };
    const fury = chain('furycutter', 2), roll = chain('rollout', 4), iceb = chain('iceball', 4);
    POWER.furycutter = (b, u) => fury(b, u, 40);
    POWER.rollout = (b, u) => roll(b, u, u.usedMoves && u.usedMoves.has('Defense Curl') ? 60 : 30);
    POWER.iceball = (b, u) => iceb(b, u, u.usedMoves && u.usedMoves.has('Defense Curl') ? 60 : 30);
    const escalate = (step) => (b, u, t, info, ctx) => step * ((ctx && ctx.hitIndex != null ? ctx.hitIndex : 0) + 1);
    POWER.triplekick = escalate(10); POWER.tripleaxel = escalate(20);
    POWER.retaliate = (b, u) => (b.sides[u.side].lastFaintTurn === b.turn - 1 ? 140 : 70);
    const fuse = (own, other) => (b, u, t, info) => (b.fusion && b.fusion.key === other && b.fusion.turn === b.turn ? info.rec.power * 2 : info.rec.power);
    POWER.fusionflare = fuse('fusionflare', 'fusionbolt'); POWER.fusionbolt = fuse('fusionbolt', 'fusionflare');
    AFTER_HIT.fusionflare = (b) => { b.fusion = { key: 'fusionflare', turn: b.turn }; }; AFTER_HIT.fusionbolt = (b) => { b.fusion = { key: 'fusionbolt', turn: b.turn }; };
    BEFORE.present = (b, u) => { u.volatiles.presentRoll = b.random(10, 'Present'); return null; };
    POWER.present = (b, u, t) => { const r = u.volatiles.presentRoll; return r >= 8 ? 0 : r >= 7 ? 120 : r >= 4 ? 80 : 40; };
    AFTER_HIT.present = () => {};
    const BERRY_GIFT = { cheri: ['Fire', 80], chesto: ['Water', 80], pecha: ['Electric', 80], rawst: ['Grass', 80], aspear: ['Ice', 80], leppa: ['Fighting', 80], oran: ['Poison', 80], persim: ['Ground', 80], lum: ['Flying', 80], sitrus: ['Psychic', 80], figy: ['Bug', 80], wiki: ['Rock', 80], mago: ['Ghost', 80], aguav: ['Dragon', 80], iapapa: ['Dark', 80], occa: ['Fire', 80], passho: ['Water', 80], wacan: ['Electric', 80], rindo: ['Grass', 80], yache: ['Ice', 80], chople: ['Fighting', 80], kebia: ['Poison', 80], shuca: ['Ground', 80], coba: ['Flying', 80], payapa: ['Psychic', 80], tanga: ['Bug', 80], charti: ['Rock', 80], kasib: ['Ghost', 80], haban: ['Dragon', 80], colbur: ['Dark', 80], babiri: ['Steel', 80], chilan: ['Normal', 80], roseli: ['Fairy', 80], liechi: ['Grass', 100], ganlon: ['Ice', 100], salac: ['Fighting', 100], petaya: ['Poison', 100], apicot: ['Ground', 100], lansat: ['Flying', 100], starf: ['Psychic', 100], enigma: ['Bug', 100], micle: ['Rock', 100], custap: ['Ghost', 100], jaboca: ['Dragon', 100], rowap: ['Dark', 100], kee: ['Fairy', 100], maranga: ['Dark', 100] };
    const gift = (b, u) => (b.itemActive(u) ? BERRY_GIFT[k9(u.item || '').replace(/berry$/, '')] : null);
    BEFORE.naturalgift = (b, u) => { if (!gift(b, u) || !/berry$/i.test(u.item)) return 'But it failed!'; u.volatiles.giftData = gift(b, u); return null; };
    POWER.naturalgift = (b, u) => u.volatiles.giftData[1];
    POST.naturalgift = (b, u) => { if (u.item) b.consumeItem(u, 'used'); };

    // ---------------- other damaging rules
    BEFORE.thunderclap = BEFORE.suckerpunch;
    BEFORE.shelltrap = (b, u) => ((u.hitLog || []).some((h) => h.turn === b.turn && h.category === 'Physical') ? null : u.name + "'s shell trap didn't work!");
    AFTER_HIT.thousandwaves = (b, u, t, info, out) => { if (!out.hitSub && !t.fainted && !b.hasType(t, 'Ghost') && !t.volatiles.trapped) { t.volatiles.trapped = { source: u }; b.addLog('volatile', t.name + ' can no longer escape!'); } };
    AFTER_HIT.anchorshot = AFTER_HIT.thousandwaves;
    AFTER_HIT.thousandarrows = (b, u, t, info, out) => { if (!out.hitSub && !t.fainted) { t.volatiles.smackedDown = true; delete t.volatiles.magnetRise; delete t.volatiles.telekinesis; } };
    AFTER_HIT.spectralthief = () => {};
    BEFORE.spectralthief = (b, u) => { u.volatiles.stealBoosts = true; return null; };
    POWER.spectralthief = (b, u, t, info) => { const ch = {}; Object.keys(t.boosts).forEach((s) => { if (t.boosts[s] > 0) { ch[s] = t.boosts[s]; t.boosts[s] = 0; } }); if (Object.keys(ch).length) { b.addLog('boost', u.name + " stole the target's boosts!"); b.boost(u, ch, u, 'Spectral Thief'); } return info.rec.power; };
    AFTER_HIT.coreenforcer = (b, u, t, info, out) => { if (!out.hitSub && !t.fainted && t.movedThisTurn && !['multitype', 'stancechange'].includes(b.abilityKey(t)) && b.itemKey(t) !== 'abilityshield') { t.abilitySuppressed = true; b.addLog('ability', t.name + "'s ability was suppressed!"); } };
    AFTER_HIT.flameburst = (b, u, t) => { const a = b.allyOf(t); if (a && !a.fainted) b.damage(a, Math.max(1, Math.floor(a.maxHp / 16)), a.name + ' was hit by the bursting flames', { indirect: true }); };
    AFTER_HIT.incinerate = (b, u, t, info, out) => { if (!out.hitSub && !t.fainted && t.item && !t.itemConsumed && /(berry| gem)$/i.test(t.item) && b.abilityKey(t) !== 'stickyhold') { b.addLog('item', t.name + "'s " + t.item + ' was burnt up!'); b.consumeItem(t, 'burnt'); } };
    AFTER_HIT.secretpower = (b, u, t, info, out) => { if (out.hitSub || t.fainted || !b.randomChance(b.abilityKey(u) === 'serenegrace' ? 60 : 30, 100, 'Secret Power')) return; const tr = b.field.terrain; if (tr === 'grassy') b.setStatus(t, 'slp', u, 'Secret Power', { quiet: true }); else if (tr === 'misty') b.boost(t, { spa: -1 }, u, 'Secret Power'); else if (tr === 'psychic') b.boost(t, { spe: -1 }, u, 'Secret Power'); else b.setStatus(t, 'par', u, 'Secret Power', { quiet: true }); };
    AFTER_HIT.hyperspacefury = (b, u, t) => { delete t.volatiles.protect; };
    POST.hyperspacefury = (b, u, ok) => { if (ok) b.boost(u, { def: -1 }, u, 'Hyperspace Fury'); };
    BEFORE.hyperspacefury = (b, u) => (/^Hoopa/.test(u.baseRec.Name) && /Unbound/i.test(u.baseRec.Name) ? null : 'But it failed! (only Hoopa Unbound can use it)');
    BEFORE.rage = (b, u) => { u.volatiles.rage = true; return null; };
    BEFORE.pursuit = () => null;
    POWER.pursuit = (b, u) => (u.volatiles.pursuing ? 80 : 40);
    const PLEDGE = { firepledge: 1, grasspledge: 1, waterpledge: 1 };
    Object.keys(PLEDGE).forEach((key) => {
        POWER[key] = (b, u) => { const p = b.pledge; return p && p.turn === b.turn && p.side === u.side && p.key !== key ? 150 : 80; };
        AFTER_HIT[key] = (b, u, t) => {
            const p = b.pledge;
            if (!p || p.turn !== b.turn || p.side !== u.side || p.key === key) { b.pledge = { key, side: u.side, turn: b.turn }; return; }
            const pair = [p.key, key].sort().join('+'); b.pledge = null;
            if (pair === 'firepledge+waterpledge') { b.sides[u.side].cond.rainbow = 4; b.addLog('field', 'A rainbow appeared!'); }
            else if (pair === 'firepledge+grasspledge') { b.sides[t.side].cond.seaOfFire = 4; b.addLog('field', 'A sea of fire enveloped the foes!'); }
            else { b.sides[t.side].cond.swamp = 4; b.addLog('field', 'A swamp enveloped the foes!'); }
        };
    });

    // ---------------- gaps found by the full-roster sweep
    const healCure = (name) => (b, u) => { let any = false; [u, b.allyOf(u)].forEach((m) => { if (!m || m.fainted) return; if (m.hp < m.maxHp && !m.volatiles.healBlock) { m.hp = Math.min(m.maxHp, m.hp + Math.floor(m.maxHp / 4)); b.addLog('heal', m.name + ' restored HP!', { mon: m.uid }); any = true; } if (m.status) { b.cureStatus(m, m.name + ' was cured!'); any = true; } }); return any || b._fail(u); };
    S('junglehealing', 'self', healCure('Jungle Healing'));
    S('corrosivegas', 'field', (b, u) => { let any = false; b.allActive().forEach((m) => { if (m === u || !m.item || m.itemConsumed || m.volatiles.substitute) return; if (b.takeItem(m, u, 'corroded')) { any = true; b.addLog('item', m.name + "'s item was corroded!"); } }); return any || b._fail(u); });
    S('coaching', 'self', (b, u) => { const a = b.allyOf(u); if (!a || a.fainted) return b._fail(u); b.boost(a, { atk: 1, def: 1 }, u, 'Coaching'); return true; });
    S('shedtail', 'self', (b, u) => { const cost = Math.ceil(u.maxHp / 2); if (u.hp <= cost || u.volatiles.substitute || !b._benchOf(u.side).length) return b._fail(u); u.hp -= cost; b.addLog('volatile', u.name + ' shed its tail to create a decoy!'); b.selfSwitches.push({ mon: u, shedSub: Math.floor(u.maxHp / 4) }); return true; });
    S('chillyreception', 'self', (b, u) => { b.setWeather('snow', 5, u, 'It started to snow!'); if (b._benchOf(u.side).length) b.selfSwitches.push({ mon: u }); return true; });
    POWER.brine = (b, u, t, info) => (t.hp <= t.maxHp / 2 ? info.rec.power * 2 : info.rec.power);
    // Plain-behaving moves: multi-hit, never-miss, crit, priority, stat source and type rules all come from moves.json / BattleCalc.
    ('doubleslap,cometpunch,payday,doublekick,furyattack,swift,spikecannon,barrage,furyswipes,bonemerang,feintattack,vitalthrow,hiddenpower,secretpower,armthrust,skyuppercut,magicalleaf,shockwave,wringout,magnetbomb,' +
        'judgment,roaroftime,synchronoise,chipaway,dualchop,psystrike,geargrind,technoblast,secretsword,disarmingvoice,revelationdance,prismaticlaser,moongeistbeam,multiattack,doubleironbash,dynamaxcannon,falsesurrender,' +
        'eternabeam,electrodrift,terastarstorm,bloodmoon,overdrive,accelerock,powerwhip').split(',').forEach((k) => CALC.add(k));

    // ---------------- Z-Move special field effects
    AFTER_HIT.genesissupernova = (b, u) => { b.setTerrain('psychic', 5, u, 'The battlefield got weird!'); };
    AFTER_HIT.splinteredstormshards = (b) => {
        if (b.field.terrain) {
            const oldT = b.field.terrain;
            b.field.terrain = null; b.field.terrainTurns = 0;
            b._updateFormAbilities();
            b.addLog('field', 'The ' + oldT + ' terrain disappeared!');
        }
    };

    // ---------------- Dynamax Max Moves (Gen 8 effects)
    const maxWeather = (w, text) => (b, u) => { b.setWeather(w, 5, u, text); };
    const maxTerrain = (t, text) => (b, u) => { b.setTerrain(t, 5, u, text); };
    const maxAllyBoost = (ch, name) => (b, u) => { [u, b.allyOf(u)].forEach((m) => { if (m && !m.fainted) b.boost(m, ch, u, name); }); };
    const maxFoeDrop = (ch, name) => (b, u) => { b.foesOf(u).forEach((m) => { if (m && !m.fainted) b.boost(m, ch, u, name); }); };
    AFTER_HIT.maxflare = maxWeather('sun', 'The sunlight turned harsh!');
    AFTER_HIT.maxgeyser = maxWeather('rain', 'It started to rain!');
    AFTER_HIT.maxhailstorm = maxWeather('snow', 'It started to snow!');
    AFTER_HIT.maxrockfall = maxWeather('sand', 'A sandstorm kicked up!');
    AFTER_HIT.maxlightning = maxTerrain('electric', 'An electric current ran across the battlefield!');
    AFTER_HIT.maxovergrowth = maxTerrain('grassy', 'Grass grew to cover the battlefield!');
    AFTER_HIT.maxmindstorm = maxTerrain('psychic', 'The battlefield got weird!');
    AFTER_HIT.maxstarfall = maxTerrain('misty', 'Mist swirled around the battlefield!');
    AFTER_HIT.maxknuckle = maxAllyBoost({ atk: 1 }, 'Max Knuckle');
    AFTER_HIT.maxooze = maxAllyBoost({ spa: 1 }, 'Max Ooze');
    AFTER_HIT.maxairstream = maxAllyBoost({ spe: 1 }, 'Max Airstream');
    AFTER_HIT.maxsteelspike = maxAllyBoost({ def: 1 }, 'Max Steelspike');
    AFTER_HIT.maxquake = maxAllyBoost({ spd: 1 }, 'Max Quake');
    AFTER_HIT.maxstrike = maxFoeDrop({ spe: -1 }, 'Max Strike');
    AFTER_HIT.maxflutterby = maxFoeDrop({ spa: -1 }, 'Max Flutterby');
    AFTER_HIT.maxwyrmwind = maxFoeDrop({ atk: -1 }, 'Max Wyrmwind');
    AFTER_HIT.maxphantasm = maxFoeDrop({ def: -1 }, 'Max Phantasm');
    AFTER_HIT.maxdarkness = maxFoeDrop({ spd: -1 }, 'Max Darkness');

    // ---------------- Gigantamax G-Max Moves
    const gmaxSideDot = (key, immuneType, text) => (b, u) => {
        const s = b.sides[1 - u.side];
        s.cond.gmaxDots = s.cond.gmaxDots || {};
        s.cond.gmaxDots[key] = { turns: 4, immuneType, name: text };
        b.addLog('field', text + ' surrounded the opposing side!');
    };
    AFTER_HIT.gmaxvinelash = gmaxSideDot('vinelash', 'Grass', 'G-Max Vine Lash');
    AFTER_HIT.gmaxwildfire = gmaxSideDot('wildfire', 'Fire', 'G-Max Wildfire');
    AFTER_HIT.gmaxcannonade = gmaxSideDot('cannonade', 'Water', 'G-Max Cannonade');
    AFTER_HIT.gmaxvolcalith = gmaxSideDot('volcalith', 'Rock', 'G-Max Volcalith');
    AFTER_HIT.gmaxbefuddle = (b, u) => { const pool = ['psn', 'par', 'slp']; b.foesOf(u).forEach((f) => { if (!f.fainted && !f.status) b.setStatus(f, pool[b.random(3, 'G-Max Befuddle')], u, 'G-Max Befuddle'); }); };
    AFTER_HIT.gmaxvoltcrash = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted) b.setStatus(f, 'par', u, 'G-Max Volt Crash'); }); };
    AFTER_HIT.gmaxgoldrush = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted) b._applyConfusion(f, u, false); }); };
    AFTER_HIT.gmaxchistrike = (b, u) => { [u, b.allyOf(u)].forEach((m) => { if (m && !m.fainted && m.critStage < 3) { m.critStage++; b.addLog('boost', m.name + ' is getting pumped!', { mon: m.uid }); } }); };
    AFTER_HIT.gmaxterror = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted) f.volatiles.trapped = { source: u }; }); b.addLog('volatile', 'Opposing Pokemon can no longer escape!'); };
    AFTER_HIT.gmaxfoamburst = maxFoeDrop({ spe: -2 }, 'G-Max Foam Burst');
    AFTER_HIT.gmaxresonance = (b, u) => { const c = b.sides[u.side].cond; if (!c.auroraVeil) { c.auroraVeil = 5; b.addLog('field', 'Aurora Veil made ' + b.sides[u.side].name + "'s team stronger!", { side: u.side, cond: 'auroraVeil' }); } };
    AFTER_HIT.gmaxcuddle = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted && u.gender && f.gender && u.gender !== f.gender) f.volatiles.infatuation = { sourceName: u.name, side: u.side, slot: u.slot }; }); };
    AFTER_HIT.gmaxreplenish = (b, u) => { [u, b.allyOf(u)].forEach((m) => { if (m && !m.fainted && !m.item && m.lastItem && /Berry$/i.test(m.lastItem)) { m.item = m.lastItem; m.itemConsumed = false; b.addLog('item', m.name + ' recovered its ' + m.item + '!'); } }); };
    AFTER_HIT.gmaxmalodor = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted) b.setStatus(f, 'psn', u, 'G-Max Malodor'); }); };
    AFTER_HIT.gmaxmeltdown = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted) { f.volatiles.torment = true; b.addLog('volatile', f.name + ' was subjected to torment!'); } }); };
    AFTER_HIT.gmaxwindrage = (b) => {
        b.field.terrain = null; b.field.terrainTurns = 0;
        b.sides.forEach((s, si) => {
            SCREENS.forEach((k) => { if (s.cond[k]) { delete s.cond[k]; b.addLog('field', SCREEN_NAMES[k] + ' wore off!', { side: si, cond: k, removed: true }); } });
            ['stealthRock', 'spikes', 'toxicSpikes', 'stickyWeb'].forEach((k) => { delete s.cond[k]; });
        });
        b.addLog('field', 'G-Max Wind Rage blew away screens, terrain, and hazards!', { clearAllHazards: true });
    };
    AFTER_HIT.gmaxgravitas = (b) => { b.field.gravity = 5; b.addLog('field', 'Gravity intensified!'); };
    AFTER_HIT.gmaxstonesurge = (b, u) => { const c = b.sides[1 - u.side].cond; if (!c.stealthRock) { c.stealthRock = true; b.addLog('field', 'Pointed stones float in the air around the opposing side!', { side: 1 - u.side, cond: 'stealthRock', layers: true }); } };
    AFTER_HIT.gmaxtartness = maxFoeDrop({ eva: -1 }, 'G-Max Tartness');
    AFTER_HIT.gmaxsweetness = (b, u) => { [u, b.allyOf(u)].forEach((m) => { if (m && !m.fainted && m.status) b.cureStatus(m, m.name + ' was cured by G-Max Sweetness!'); }); };
    const gmaxBind = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted && !f.volatiles.partialTrap) { f.volatiles.partialTrap = { turns: 4 + b.random(2, 'G-Max bind'), source: u }; b.addLog('volatile', f.name + ' was trapped in the vortex!'); } }); };
    AFTER_HIT.gmaxsandblast = gmaxBind;
    AFTER_HIT.gmaxcentiferno = gmaxBind;
    AFTER_HIT.gmaxstunshock = (b, u) => { const pool = ['psn', 'par']; b.foesOf(u).forEach((f) => { if (!f.fainted && !f.status) b.setStatus(f, pool[b.random(2, 'G-Max Stun Shock')], u, 'G-Max Stun Shock'); }); };
    AFTER_HIT.gmaxsmite = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted) b._applyConfusion(f, u, false); }); };
    AFTER_HIT.gmaxsnooze = (b, u, t) => { if (t && !t.fainted && !t.status && !t.volatiles.yawn && b.randomChance(50, 100, 'G-Max Snooze')) { t.volatiles.yawn = { turns: 2 }; b.addLog('volatile', t.name + ' grew drowsy!'); } };
    AFTER_HIT.gmaxfinale = (b, u) => { [u, b.allyOf(u)].forEach((m) => { if (m && !m.fainted) b.heal(m, Math.max(1, Math.floor(m.maxHp / 6)), m.name + ' restored HP from G-Max Finale!'); }); };
    AFTER_HIT.gmaxsteelsurge = (b, u) => { const c = b.sides[1 - u.side].cond; if ((c.spikes || 0) < 3) { c.spikes = (c.spikes || 0) + 1; b.addLog('field', 'Sharp steel spikes were scattered on the opposing side!', { side: 1 - u.side, cond: 'spikes', layers: c.spikes }); } };
    AFTER_HIT.gmaxdepletion = (b, u) => { b.foesOf(u).forEach((f) => { if (!f.fainted && f.lastMove) { const mv = f.moves.find((x) => x.name === f.lastMove); if (mv && mv.pp > 0) { mv.pp = Math.max(0, mv.pp - 2); b.addLog('volatile', f.name + "'s " + mv.name + ' lost 2 PP!'); } } }); };
    // G-Max One Blow / Rapid Flow bypass Protect/Max Guard (handled in engine protection check)
    // G-Max Drum Solo / Fireball / Hydrosnipe ignore target's ability (Mold Breaker style)

    return { IMPL, AFTER_HIT, BEFORE, POST, CALC, UNIMPL, POWER, HITS, DELAYED };
});
