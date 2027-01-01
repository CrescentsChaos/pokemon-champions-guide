/**
 * Ability behavior for the simulator (stage 1b). Pure logic, no DOM.
 * Every ability in the Champions pools is classified in STATUS:
 *   engine      - implemented here (hooks called by engine.js)
 *   calc        - its whole effect is a damage/stat modifier already done by BattleCalc (or the bridge adjusters)
 *   passive     - has no effect in a Doubles battle simulation (documented in `note`)
 *   partial     - implemented in part (see `note`)
 *   unimplemented - not implemented; the engine logs it the first time it appears in a battle
 * Hooks (all optional): onSwitchIn(b,mon) onSwitchOut(b,mon) onTryHit(b,user,target,info) -> true if the move is stopped
 * onDamagingHit(b,user,target,info,out) onUserHit(b,user,target,info,out) onKo(b,user,target,info) onResidual(b,mon)
 * onModifyPriority(b,mon,info,pri) onHalfHp(b,mon)
 * UMD: Node (require) and browser (window.Sim.Abilities).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.Abilities = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const HOOKS = {}; const STATUS = {};
    const SCREEN_NAMES = { reflect: 'Reflect', lightScreen: 'Light Screen', auroraVeil: 'Aurora Veil' };
    const def = (key, state, hooks, note) => { if (hooks) HOOKS[key] = hooks; STATUS[key] = { state, note: note || '' }; };
    const calc = (keys, note) => keys.split(',').forEach((k) => def(k.trim(), 'calc', null, note));
    const passive = (keys, note) => keys.split(',').forEach((k) => def(k.trim(), 'passive', null, note));
    const unimpl = (key, note) => def(key, 'unimplemented', null, note);

    // ----- tables the engine reads directly -----
    const STAT_DROP_BLOCK = { clearbody: 'all', whitesmoke: 'all', hypercutter: ['atk'], bigpecks: ['def'], keeneye: ['acc'], illuminate: ['acc'] };
    const STATUS_IMMUNE = { limber: ['par'], insomnia: ['slp'], vitalspirit: ['slp'], immunity: ['psn', 'tox'], magmaarmor: ['frz'], waterveil: ['brn'], waterbubble: ['brn'], thermalexchange: ['brn'], purifyingsalt: 'all' };
    // abilities Mold Breaker (and friends) ignore when they belong to the target
    const BREAKABLE = new Set(['voltabsorb', 'waterabsorb', 'dryskin', 'eartheater', 'flashfire', 'motordrive', 'lightningrod', 'stormdrain', 'sapsipper', 'levitate', 'eelevate', 'soundproof',
        'bulletproof', 'overcoat', 'goodasgold', 'magicbounce', 'telepathy', 'clearbody', 'whitesmoke', 'hypercutter', 'bigpecks', 'keeneye', 'illuminate', 'limber', 'insomnia', 'vitalspirit', 'immunity',
        'magmaarmor', 'waterveil', 'waterbubble', 'thermalexchange', 'purifyingsalt', 'leafguard', 'sweetveil', 'flowerveil', 'sturdy', 'disguise', 'simple', 'multiscale', 'filter', 'solidrock', 'furcoat', 'fluffy', 'heatproof',
        'thickfat', 'punkrock', 'friendguard', 'battlearmor', 'shellarmor', 'shielddust', 'innerfocus', 'oblivious', 'owntempo', 'scrappy', 'aromaveil', 'mirrorarmor', 'sandveil', 'snowcloak', 'tangledfeet',
        'wonderskin', 'unaware', 'contrary', 'armortail', 'queenlymajesty', 'suctioncups', 'stickyhold', 'guarddog', 'defiant', 'competitive', 'auraguard', 'cloudnine']);

    const ABSORB = {
        voltabsorb: { t: 'Electric', heal: [1, 4] }, waterabsorb: { t: 'Water', heal: [1, 4] }, dryskin: { t: 'Water', heal: [1, 4] }, eartheater: { t: 'Ground', heal: [1, 4] },
        flashfire: { t: 'Fire', flash: true }, motordrive: { t: 'Electric', boost: { spe: 1 } }, lightningrod: { t: 'Electric', boost: { spa: 1 } },
        stormdrain: { t: 'Water', boost: { spa: 1 } }, sapsipper: { t: 'Grass', boost: { atk: 1 } }
    };
    const POWDER = new Set(['spore', 'sleeppowder', 'stunspore', 'poisonpowder', 'cottonspore', 'ragepowder', 'magicpowder', 'powder']);
    // status moves Magic Bounce can reflect (moves.json has no "reflectable" flag)
    const REFLECTABLE = new Set(['toxic', 'thunderwave', 'willowisp', 'spore', 'sleeppowder', 'stunspore', 'poisonpowder', 'glare', 'confuseray', 'supersonic', 'swagger', 'flatter', 'taunt', 'torment', 'encore', 'disable',
        'leechseed', 'yawn', 'attract', 'toxicspikes', 'stealthrock', 'spikes', 'stickyweb', 'whirlwind', 'roar', 'growl', 'leer', 'tailwhip', 'screech', 'stringshot', 'sweetscent', 'charm', 'featherdance', 'faketears',
        'metalsound', 'cottonspore', 'scaryface', 'captivate', 'tickle', 'memento', 'gastroacid', 'worryseed', 'simplebeam', 'entrainment', 'skillswap', 'roleplay', 'soak', 'foresscurse', 'trickortreat', 'mimic', 'darkvoid', 'lovelykiss', 'hypnosis', 'sing', 'grasswhistle', 'teeterdance', 'swagger']);

    const monLabel = (m) => m.name;
    function reactBoost(key, types, when, boost) { return { onDamagingHit(b, user, t, info, out) { if (out.hitSub || t.fainted) return; if (when(b, info, out, t)) b.boost(t, boost, t, key); } }; }

    // ===================== switch-in / switch-out =====================
    def('intimidate', 'engine', {
        onSwitchIn(b, m) {
            b.addLog('ability', m.name + "'s Intimidate!");
            b.foesOf(m).forEach((f) => {
                if (f.volatiles.substitute) return;
                const fk = b.defAbilityKey(f, m);
                if (['innerfocus', 'oblivious', 'owntempo', 'scrappy'].includes(fk)) { b.addLog('ability', f.name + "'s " + f.ability + ' prevents it!'); return; }
                if (fk === 'guarddog') { b.boost(f, { atk: 1 }, f, 'Guard Dog'); return; }
                const ok = b.boost(f, { atk: -1 }, m, 'Intimidate');
                if (ok) {
                    if (fk === 'rattled') b.boost(f, { spe: 1 }, f, 'Rattled', { noTriggers: true });
                    if (b.itemKey(f) === 'adrenalineorb') { b.consumeItem(f, 'used'); b.boost(f, { spe: 1 }, f, 'Adrenaline Orb', { noTriggers: true }); }
                }
            });
        }
    });
    const weatherSetter = (key, w) => def(key, 'engine', { onSwitchIn(b, m) { b.setWeather(w, 5, m); } });
    weatherSetter('drizzle', 'rain'); weatherSetter('drought', 'sun'); weatherSetter('sandstream', 'sand'); weatherSetter('snowwarning', 'snow');
    const terrainSetter = (key, t) => def(key, 'engine', { onSwitchIn(b, m) { b.setTerrain(t, 5, m); } });
    terrainSetter('electricsurge', 'electric'); terrainSetter('grassysurge', 'grassy'); terrainSetter('psychicsurge', 'psychic');
    def('screencleaner', 'engine', { onSwitchIn(b, m) { b.sides.forEach((s) => { Object.keys(SCREEN_NAMES).forEach((k) => { if (s.cond[k]) { delete s.cond[k]; b.addLog('field', 'Screen Cleaner removed ' + SCREEN_NAMES[k] + '.'); } }); }); } });
    def('frisk', 'engine', { onSwitchIn(b, m) { b.foesOf(m).forEach((f) => { if (f.item && !f.itemConsumed) b.addLog('ability', m.name + ' frisked ' + f.name + ' and found its ' + f.item + '!'); }); } });
    def('anticipation', 'engine', { onSwitchIn(b, m) {
        const danger = b.foesOf(m).some((f) => f.moves.some((mv) => { const r = mv.rec; if (r.damage_class === 'Status') return false; const eff = r.effects || {}; if (eff.fixedDamage && eff.fixedDamage.kind === 'ohko') return true; if (['Self Destruct', 'Explosion'].includes(r.name)) return true; return b.env.BC.getTypeModifier(r.type, b.typesOf(m)) > 1; }));
        if (danger) b.addLog('ability', m.name + ' shuddered!');
    } });
    def('download', 'engine', { onSwitchIn(b, m) { const f = b.foesOf(m); if (!f.length) return; const d = f.reduce((a, x) => a + x.stats.def, 0), s = f.reduce((a, x) => a + x.stats.spd, 0); b.boost(m, s < d ? { spa: 1 } : { atk: 1 }, m, 'Download'); } });
    def('costar', 'engine', { onSwitchIn(b, m) { const a = b.allyOf(m); if (a) { Object.assign(m.boosts, a.boosts); m.critStage = a.critStage; b.addLog('ability', m.name + ' copied ' + a.name + "'s stat changes!"); } } });
    def('curiousmedicine', 'engine', { onSwitchIn(b, m) { const a = b.allyOf(m); if (a) { Object.keys(a.boosts).forEach((k) => { a.boosts[k] = 0; }); b.addLog('ability', m.name + ' reset ' + a.name + "'s stat changes!"); } } });
    def('supersweetsyrup', 'engine', { onSwitchIn(b, m) { m.once = m.once || {}; if (m.once.syrup) return; m.once.syrup = true; b.foesOf(m).forEach((f) => b.boost(f, { eva: -1 }, m, 'Supersweet Syrup')); } });
    def('hospitality', 'engine', { onSwitchIn(b, m) { const a = b.allyOf(m); if (a) b.heal(a, Math.max(1, Math.floor(a.maxHp / 4)), a.name + ' was served hospitality'); } },
        'heals the ally by 1/4 max HP (the data says "a small amount"; Showdown value)');
    def('slowstart', 'engine', { onSwitchIn(b, m) { m.volatiles.slowStart = { turns: 5 }; b.addLog('ability', m.name + " can't get it going!"); }, onResidual(b, m) { const s = m.volatiles.slowStart; if (s && --s.turns <= 0) { delete m.volatiles.slowStart; b.addLog('ability', m.name + ' finally got its act together!'); } } });
    def('trace', 'engine', { onSwitchIn(b, m) {
        const cands = b.foesOf(m).filter((f) => f.ability && !['trace', 'illusion', 'imposter', 'commander', 'receiver', 'powerofalchemy'].includes(b.abilityKey(f)));
        if (!cands.length) return;
        const f = cands[b.random(cands.length, 'Trace target')]; m.ability = f.ability;
        b.addLog('ability', m.name + ' traced ' + f.name + "'s " + f.ability + '!'); b._onGainAbility(m, { from: 'trace' });
    } });
    def('naturalcure', 'engine', { onSwitchOut(b, m) { if (m.status) { m.status = null; m.statusTurns = 0; m.toxicN = 0; } } });
    def('regenerator', 'engine', { onSwitchOut(b, m) { m.hp = Math.min(m.maxHp, m.hp + Math.floor(m.maxHp / 3)); } });
    def('emergencyexit', 'engine', { onHalfHp(b, m) { if (!m.fainted && b._benchOf(m.side).length) { b.addLog('ability', m.name + ' went to safety!'); b.selfSwitches.push({ mon: m, pass: false }); } } });
    def('pressure', 'engine', null, 'extra PP use is applied by the engine');
    def('unnerve', 'engine', null, 'foes cannot eat Berries (checked by the engine)');
    def('klutz', 'engine', null, 'held items are inactive (engine itemActive)');
    def('cloudnine', 'engine', null, 'weather suppressed (engine effectiveWeather)');
    def('moldbreaker', 'engine', null, 'ignores BREAKABLE target abilities (engine defAbilityKey) and BattleCalc ignores them for damage');
    def('shadowtag', 'engine', null, 'traps foes (engine _isTrapped)');
    def('suctioncups', 'engine', null, 'blocks forced switches');
    def('guarddog', 'engine', null, 'boosts instead of Intimidate drop; blocks forced switches');
    def('stickyhold', 'engine', null, 'items cannot be taken');
    def('stalwart', 'engine', null, 'ignores redirection');
    def('longreach', 'engine', null, 'moves do not make contact');
    def('noguard', 'engine', null, 'all moves involving the holder never miss');
    def('infiltrator', 'engine', null, 'ignores screens (BattleCalc), Substitute and Safeguard (engine)');
    def('unseenfist', 'engine', null, 'contact moves bypass Protect (engine; damage via BattleCalc)');
    def('piercingdrill', 'engine', null, 'contact moves bypass Protect for 1/4 damage (engine + BattleCalc)');

    // ===================== absorb / immunity before the hit =====================
    Object.keys(ABSORB).forEach((k) => {
        const a = ABSORB[k];
        def(k, 'engine', { onTryHit(b, user, t, info) {
            if (t === user) return false;
            if (b.moveTypeOf(user, info.rec) !== a.t) return false;
            if (a.heal) { if (t.hp >= t.maxHp) b.addLog('ability', t.name + "'s " + t.ability + ' made ' + info.rec.name + ' useless!'); else b.heal(t, Math.max(1, Math.floor(t.maxHp * a.heal[0] / a.heal[1])), t.name + ' restored HP with ' + t.ability); }
            else if (a.boost) b.boost(t, a.boost, t, t.ability, { noTriggers: true });
            else if (a.flash) { t.volatiles.abilityActive = true; b.addLog('ability', t.name + "'s Fire-type moves were powered up!"); }
            return true;
        } });
    });
    def('levitate', 'engine', null, 'Ground immunity from BattleCalc; ungrounded status handled by engine isGrounded');
    def('eelevate', 'engine', { onKo(b, user) { const best = ['atk', 'def', 'spa', 'spd', 'spe'].reduce((a, k) => (user.stats[k] > user.stats[a] ? k : a), 'atk'); b.boost(user, { [best]: 1 }, user, 'Eelevate'); } },
        'floats and gets the KO boost; Ground immunity uses the Levitate path via the bridge alias');
    def('soundproof', 'engine', { onTryHit(b, user, t, info) { if (t !== user && info.sound) { b.addLog('ability', t.name + "'s Soundproof blocks " + info.rec.name + '!'); return true; } return false; } });
    def('bulletproof', 'engine', { onTryHit(b, user, t, info) { if (t !== user && info.tags.includes('Ball & Bomb')) { b.addLog('ability', t.name + "'s Bulletproof blocks " + info.rec.name + '!'); return true; } return false; } });
    def('overcoat', 'engine', { onTryHit(b, user, t, info) { if (t !== user && POWDER.has(info.key)) { b.addLog('ability', t.name + "'s Overcoat blocks " + info.rec.name + '!'); return true; } return false; } },
        'powder moves blocked (move list is hand-written: moves.json has no powder flag); sandstorm immunity in residual');
    def('goodasgold', 'engine', { onTryHit(b, user, t, info) { if (t !== user && info.isStatus && t.side !== user.side) { b.addLog('ability', t.name + "'s Good as Gold blocks " + info.rec.name + '!'); return true; } return false; } });
    def('telepathy', 'engine', { onTryHit(b, user, t, info) { if (t !== user && t.side === user.side && !info.isStatus) { b.addLog('ability', t.name + ' avoids attacks by its ally!'); return true; } return false; } });
    def('magicbounce', 'engine', { onTryHit(b, user, t, info) {
        if (t.side === user.side || !info.isStatus || !REFLECTABLE.has(info.key) || info.bouncing) return false;
        b.addLog('ability', t.name + "'s Magic Bounce reflected " + info.rec.name + '!');
        b.bounceMove(t, user, info); return true;
    } });
    const priorityBlock = (key) => def(key, 'engine', null, 'blocks priority moves aimed at the holder or its ally (engine)');
    priorityBlock('armortail'); priorityBlock('queenlymajesty');
    def('wonderskin', 'passive', null, 'not in Champions pools');

    // ===================== contact / reaction after being hit =====================
    const contactStatus = (key, status, chance) => def(key, 'engine', { onDamagingHit(b, user, t, info, out) { if (out.hitSub || user.fainted || !b.makesContact(user, info)) return; if (b.randomChance(chance, 100, t.name + "'s " + t.ability)) b.setStatus(user, status, t, t.ability, { quiet: true }); } });
    contactStatus('static', 'par', 30); contactStatus('flamebody', 'brn', 30); contactStatus('poisonpoint', 'psn', 30);
    def('effectspore', 'engine', { onDamagingHit(b, user, t, info, out) {
        if (out.hitSub || user.fainted || !b.makesContact(user, info) || b.hasType(user, 'Grass') || b.abilityKey(user) === 'overcoat') return;
        if (!b.randomChance(30, 100, t.name + "'s Effect Spore")) return;
        const pick = ['psn', 'par', 'slp'][b.random(3, 'Effect Spore status')]; b.setStatus(user, pick, t, 'Effect Spore', { quiet: true });
    } });
    def('roughskin', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted && b.makesContact(user, info)) b.damage(user, Math.max(1, Math.floor(user.maxHp / 8)), user.name + ' was hurt by ' + t.name + "'s Rough Skin", { indirect: true }); } });
    def('gooey', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted && b.makesContact(user, info)) b.boost(user, { spe: -1 }, t, 'Gooey'); } });
    def('cutecharm', 'engine', { onDamagingHit(b, user, t, info, out) { if (out.hitSub || user.fainted || !b.makesContact(user, info) || user.volatiles.infatuation) return; if (!(user.gender && t.gender && user.gender !== t.gender)) return; if (b.randomChance(30, 100, "Cute Charm")) { user.volatiles.infatuation = { sourceName: t.name, side: t.side, slot: t.slot }; b.addLog('volatile', user.name + ' fell in love with ' + t.name + '!'); } } });
    def('mummy', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted && b.makesContact(user, info) && b.abilityKey(user) !== 'mummy') { user.ability = t.ability; b.addLog('ability', user.name + "'s ability became Mummy!"); b._onGainAbility(user); } } });
    def('wanderingspirit', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted && b.makesContact(user, info)) { const a = user.ability; user.ability = t.ability; t.ability = a; b.addLog('ability', t.name + ' swapped abilities with ' + user.name + '!'); b._onGainAbility(t); b._onGainAbility(user); } } });
    def('pickpocket', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted && b.makesContact(user, info) && !t.item && user.item && !user.itemConsumed) { const it = b.takeItem(user, t); if (it) { t.item = it; t.itemConsumed = false; b.addLog('ability', t.name + ' stole ' + user.name + "'s " + it + '!'); } } } });
    def('cursedbody', 'engine', { onDamagingHit(b, user, t, info, out) { if (out.hitSub || user.fainted || user.volatiles.disable) return; if (b.randomChance(30, 100, "Cursed Body")) { user.volatiles.disable = { move: info.rec.name, turns: 5 }; b.addLog('ability', user.name + "'s " + info.rec.name + ' was disabled!'); } } });
    def('spicyspray', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted) b.setStatus(user, 'brn', t, 'Spicy Spray', { quiet: true }); } }, 'burns the attacker whenever it takes move damage (the data states no chance)');
    def('aftermath', 'engine', { onKoByHit(b, user, t, info) { if (b.makesContact(user, info) && !user.fainted) b.damage(user, Math.max(1, Math.floor(user.maxHp / 4)), user.name + " was hurt by Aftermath", { indirect: true }); } });
    def('innardsout', 'engine', { onKoByHit(b, user, t, info, out) { if (!user.fainted) b.damage(user, out.dealt, user.name + " was hurt by Innards Out"); } });
    def('toxicdebris', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && info.rec.damage_class === 'Physical') { const c = b.sides[user.side].cond; if ((c.toxicSpikes || 0) < 2) { c.toxicSpikes = (c.toxicSpikes || 0) + 1; b.addLog('field', 'Poison spikes were scattered around the foe!', { side: user.side, cond: 'toxicSpikes', layers: c.toxicSpikes }); } } } });
    def('seedsower', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub) b.setTerrain('grassy', 5, t); } });
    def('sandspit', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub) b.setWeather('sand', 5, t); } });
    def('electromorphosis', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub) { t.volatiles.abilityActive = true; b.addLog('ability', t.name + ' became charged!'); } } });
    def('angerpoint', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && out.crit && !t.fainted) { t.boosts.atk = 6; b.addLog('ability', t.name + ' maxed its Attack!'); } } });
    def('berserk', 'engine', { onHalfHp(b, m) { b.boost(m, { spa: 1 }, m, 'Berserk'); } });
    def('justified', 'engine', reactBoost('Justified', null, (b, info) => b.moveTypeOf(null, info.rec) === 'Dark', { atk: 1 }));
    def('rattled', 'engine', reactBoost('Rattled', null, (b, info) => ['Dark', 'Ghost', 'Bug'].includes(info.rec.type), { spe: 1 }), 'also triggers on Intimidate');
    def('stamina', 'engine', reactBoost('Stamina', null, () => true, { def: 1 }));
    def('watercompaction', 'engine', reactBoost('Water Compaction', null, (b, info) => info.rec.type === 'Water', { def: 2 }));
    def('thermalexchange', 'engine', reactBoost('Thermal Exchange', null, (b, info) => info.rec.type === 'Fire', { atk: 1 }));
    def('weakarmor', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && info.rec.damage_class === 'Physical') b.boost(t, { def: -1, spe: 2 }, t, 'Weak Armor', { noTriggers: true }); } });
    def('steadfast', 'engine', null, 'flinching boosts Speed (engine _beforeMove)');
    def('colorchange', 'engine', { onDamagingHit(b, user, t, info, out) { const ty = info.rec.type; if (!out.hitSub && ty && !t.terastallized && !(t.types.length === 1 && t.types[0] === ty)) { t.types = [ty]; b.addLog('ability', t.name + ' became ' + ty + ' type!'); } } });
    def('disguise', 'engine', null, 'absorbs the first damaging hit and takes 1/8 max HP (engine _dealMoveDamage)');
    def('sturdy', 'engine', null, 'survives a hit from full HP with 1 HP; OHKO moves fail (engine _dealMoveDamage)');

    // ===================== user-side after hit =====================
    def('poisontouch', 'engine', { onUserHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && b.makesContact(user, info) && b.randomChance(30, 100, "Poison Touch")) b.setStatus(t, 'psn', user, 'Poison Touch', { quiet: true }); } });
    def('stench', 'engine', { onUserHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && !t.movedThisTurn && (info.eff.flinch == null) && b.randomChance(10, 100, 'Stench')) t.volatiles.flinch = true; } });
    def('magician', 'engine', { onUserHit(b, user, t, info, out) { if (!out.hitSub && !user.item && t.item && !t.itemConsumed) { const it = b.takeItem(t, user); if (it) { user.item = it; user.itemConsumed = false; b.addLog('ability', user.name + ' stole ' + t.name + "'s " + it + '!'); } } } });
    def('moxie', 'engine', { onKo(b, user) { b.boost(user, { atk: 1 }, user, 'Moxie'); } });
    def('battlebond', 'engine', { onKo(b, user, target) { if (target && target.side === user.side) return; user.once = user.once || {}; if (user.once.bond) return; user.once.bond = true; b.boost(user, { atk: 1, spa: 1, spe: 1 }, user, 'Battle Bond'); } }, 'first opposing KO: permanently +1 Atk/SpA/Spe once per battle');
    def('shielddust', 'engine', null, 'blocks the additional effects of moves (engine)');
    def('sheerforce', 'engine', null, 'removes secondary effects (engine); the x1.3 damage comes from BattleCalc (which uses a fixed list of moves)');

    // ===================== residual / weather / speed =====================
    def('speedboost', 'engine', { onResidual(b, m) { b.boost(m, { spe: 1 }, m, 'Speed Boost'); } });
    def('moody', 'engine', { onResidual(b, m) {
        const ks = ['atk', 'def', 'spa', 'spd', 'spe', 'acc', 'eva']; const up = ks.filter((k) => m.boosts[k] < 6);
        if (!up.length) return; const u = up[b.random(up.length, 'Moody raise')];
        const dn = ks.filter((k) => k !== u && m.boosts[k] > -6); const ch = { [u]: 2 }; if (dn.length) ch[dn[b.random(dn.length, 'Moody lower')]] = -1;
        b.boost(m, ch, m, 'Moody', { noTriggers: true });
    } });
    def('shedskin', 'engine', { onResidual(b, m) { if (m.status && b.randomChance(1, 3, 'Shed Skin')) b.cureStatus(m, m.name + "'s Shed Skin cured its status!"); } });
    def('hydration', 'engine', { onResidual(b, m) { if (m.status && b.effectiveWeather() === 'rain') b.cureStatus(m, m.name + "'s Hydration cured its status!"); } });
    def('healer', 'engine', { onResidual(b, m) { const a = b.allyOf(m); if (a && a.status && b.randomChance(30, 100, 'Healer')) b.cureStatus(a, m.name + "'s Healer cured " + a.name + '!'); } });
    def('raindish', 'engine', { onResidual(b, m) { if (b.effectiveWeather() === 'rain') b.heal(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' restored HP with Rain Dish'); } });
    def('icebody', 'engine', { onResidual(b, m) { if (['snow', 'hail'].includes(b.effectiveWeather())) b.heal(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' restored HP with Ice Body'); } });
    const dry = HOOKS.dryskin || {};
    HOOKS.dryskin = Object.assign({}, dry, { onResidual(b, m) {
        const w = b.effectiveWeather();
        if (w === 'rain') b.heal(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' restored HP with Dry Skin');
        else if (w === 'sun') b.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' was hurt by the sun (Dry Skin)', { indirect: true });
    } });
    def('solarpower', 'engine', { onResidual(b, m) { if (b.effectiveWeather() === 'sun') b.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' was hurt by Solar Power', { indirect: true }); } }, 'Sp. Atk boost in sun comes from the bridge adjuster');
    def('poisonheal', 'engine', null, 'heals 1/8 instead of poison damage (engine residual)');
    def('harvest', 'engine', { onResidual(b, m) { if (m.itemConsumed && /Berry$/.test(m.lastItem || '') && !m.item || (m.itemConsumed && /Berry$/.test(m.lastItem || ''))) { const sun = b.effectiveWeather() === 'sun'; if (sun || b.randomChance(1, 2, 'Harvest')) { m.item = m.lastItem; m.itemConsumed = false; b.addLog('ability', m.name + ' harvested its ' + m.item + '!'); } } } });
    def('cheekpouch', 'engine', null, 'heals 1/3 max HP when a Berry is eaten (engine)');
    def('ripen', 'engine', null, 'doubles Berry effects: Sitrus/Oran/Leppa and forced eating (engine + Items.berryEffect); resist Berries x0.25 in BattleCalc');
    def('gluttony', 'passive', null, 'pinch Berries in this ruleset already trigger at 1/2 HP');
    def('earlybird', 'engine', null, 'sleep counter drops twice as fast (engine _beforeMove)');
    def('prankster', 'engine', { onModifyPriority(b, m, info, pri) { return info.isStatus ? pri + 1 : pri; } }, 'status moves fail against Dark-type foes (engine)');
    def('galewings', 'engine', { onModifyPriority(b, m, info, pri) { return b.moveTypeOf(m, info.rec) === 'Flying' && m.hp === m.maxHp ? pri + 1 : pri; } });
    def('stall', 'engine', { onModifyPriority(b, m, info, pri) { return pri - 0.1; } });

    // ===================== accuracy / critical hits / misc engine checks =====================
    def('compoundeyes', 'engine', null, 'accuracy x1.3 (engine)');
    def('hustle', 'engine', null, 'physical accuracy x0.8 (engine); Attack x1.5 from BattleCalc');
    def('sandveil', 'engine', null, 'evasion x0.8 in sand (engine)');
    def('snowcloak', 'engine', null, 'evasion x0.8 in snow (engine)');
    def('tangledfeet', 'engine', null, 'evasion x0.5 while confused (engine)');
    def('battlearmor', 'engine', null, 'no critical hits against the holder (engine)');
    def('shellarmor', 'engine', null, 'no critical hits against the holder (engine)');
    def('superluck', 'engine', null, '+1 critical-hit stage (engine)');
    def('merciless', 'engine', null, 'always crits poisoned targets (engine)');
    def('rockhead', 'engine', null, 'no recoil damage except Struggle (engine)');
    def('magicguard', 'engine', null, 'immune to indirect damage (engine damage opts.indirect + BattleCalc)');
    def('innerfocus', 'engine', null, 'immune to flinching and Intimidate (engine)');
    def('owntempo', 'engine', null, 'immune to confusion and Intimidate (engine)');
    def('oblivious', 'engine', null, 'immune to infatuation, Taunt and Intimidate (engine)');
    def('scrappy', 'engine', null, 'immune to Intimidate (engine); Normal/Fighting hit Ghosts handled in the bridge type override');
    def('aromaveil', 'engine', null, 'protects the side from Taunt/Torment/Encore/Disable/Cursed Body (engine)');
    def('sweetveil', 'engine', null, 'protects the side from sleep (engine statusBlocker)');
    def('flowerveil', 'engine', null, 'protects Grass allies from status and stat drops (engine)');
    def('leafguard', 'engine', null, 'no status in sun (engine statusBlocker)');
    def('immunity', 'engine', null, 'engine statusBlocker'); def('limber', 'engine', null, 'engine statusBlocker'); def('insomnia', 'engine', null, 'engine statusBlocker');
    def('vitalspirit', 'engine', null, 'engine statusBlocker'); def('magmaarmor', 'engine', null, 'engine statusBlocker'); def('waterveil', 'engine', null, 'engine statusBlocker');
    def('purifyingsalt', 'engine', null, 'status immunity (engine) + Ghost damage halved (bridge adjuster)');
    def('clearbody', 'engine', null, 'engine boost()'); def('whitesmoke', 'engine', null, 'engine boost()'); def('hypercutter', 'engine', null, 'engine boost()');
    def('bigpecks', 'engine', null, 'engine boost()'); def('keeneye', 'engine', null, 'engine boost()'); def('illuminate', 'engine', null, 'engine boost()');
    def('mirrorarmor', 'engine', null, 'engine boost()'); def('contrary', 'engine', null, 'engine boost() + BattleCalc');
    def('defiant', 'engine', null, 'engine boost()'); def('competitive', 'engine', null, 'engine boost()'); def('opportunist', 'engine', null, 'engine boost()');
    def('synchronize', 'engine', null, 'engine setStatus()'); def('liquidooze', 'engine', null, 'drain damages the drainer (engine)');
    def('protean', 'engine', { onBeforeMove(b, m, info) { m.once = m.once || {}; const ty = b.moveTypeOf(m, info.rec); if (ty && !m.volatiles.proteanUsed && !(m.types.length === 1 && m.types[0] === ty)) { m.volatiles.proteanUsed = true; m.types = [ty]; b.addLog('ability', m.name + ' became ' + ty + ' type!'); } } }, 'once per switch-in (as the data says)');
    def('libero', 'engine', HOOKS.protean, 'once per switch-in');
    def('damp', 'engine', null, 'blocks Self-Destruct/Explosion (engine)');
    def('stakeout', 'engine', null, 'x2 vs a target that just switched in (bridge adjuster)');
    def('auraguard', 'engine', null, 'halves contact damage taken (bridge adjuster; description supplied by the user)');
    def('firemane', 'engine', null, 'Fire moves x1.5 (bridge adjuster; missing in BattleCalc)');
    def('plus', 'engine', null, 'Sp. Atk x1.5 with a Plus/Minus ally (bridge adjuster)'); def('minus', 'engine', null, 'Sp. Atk x1.5 with a Plus/Minus ally (bridge adjuster)');
    def('rivalry', 'engine', null, 'x1.25/x0.75 by gender (bridge adjuster; needs genders in the paste)');
    def('analytic', 'engine', null, 'x1.3 when moving last (bridge adjuster)');
    def('sandforce', 'engine', null, 'x1.3 Rock/Ground/Steel in sand (bridge adjuster)');
    def('grasspelt', 'engine', null, 'Defense x1.5 on Grassy Terrain (bridge adjuster)');
    def('fairyaura', 'engine', null, 'Fairy moves x4/3 for everyone (bridge adjuster)');

    // ===================== calc-only (damage / stat modifiers) =====================
    calc('adaptability,aerilate,blaze,dragonize,dragonsmaw,filter,fluffy,furcoat,guts,heatproof,heavymetal,hugepower,ironfist,lightmetal,marvelscale,megalauncher,multiscale,overgrow,parentalbond,pixilate,punkrock,purepower,quickfeet,reckless,refrigerate,sandrush,sharpness,slushrush,sniper,solidrock,steelyspirit,strongjaw,supremeoverlord,surgesurfer,swarm,swiftswim,chlorophyll,technician,thickfat,torrent,toughclaws,toxicboost,transistor,unburden,megasol,skilllink,liquidvoice,friendguard',
        'handled entirely by BattleCalc (damage/stat modifier); Parental Bond uses the calc\'s combined roll as one hit');
    calc('unaware', 'stat-stage ignoring handled by BattleCalc if its tables contain it; otherwise see docs/sim-coverage.md');
    passive('runaway,pickup', 'wild-battle only / needs item-history tracking not used in battles of this format');

    // ===================== formes, copying and positional abilities (previously unimplemented) =====================
    // Abilities that cannot be copied / swapped / replaced by Receiver, Doodle, Role Play-style effects.
    // Abilities that cannot be suppressed by Gastro Acid, Neutralizing Gas, or Mold Breaker-style effects.
    const NO_SUPPRESS = new Set(['multitype', 'stancechange', 'schooling', 'comatose', 'shieldsdown', 'rkssystem', 'powerconstruct', 'zerotohero', 'terashift', 'teraformzero', 'battlebond', 'disguise', 'iceface', 'gulpmissile', 'hungerswitch', 'zenmode', 'embodyaspect']);
    const NO_COPY = new Set(['wonderguard', 'multitype', 'illusion', 'stancechange', 'schooling', 'comatose', 'shieldsdown', 'disguise', 'rkssystem', 'battlebond', 'powerconstruct', 'iceface', 'gulpmissile',
        'embodyaspect', 'asoneglastrier', 'asonespectrier', 'terashift', 'terashell', 'teraformzero', 'protosynthesis', 'quarkdrive', 'poisonpuppeteer', 'neutralizinggas', 'hungerswitch', 'zenmode', 'zerotohero', 'commander', 'receiver', 'powerofalchemy', 'trace', 'forecast', 'flowergift', 'imposter']);
    def('commander', 'engine', { onSwitchIn(b, m) {
        if (b._resolvingEntry) return;
        const a = b.allyOf(m);
        if (!a || !/^Dondozo/.test(a.baseRec.Name) || a.volatiles.commanded || m.volatiles.commanding) return;
        m.volatiles.commanding = a.uid; m.volatiles.invulnerable = 'commander'; a.volatiles.commanded = m.uid;
        b.addLog('ability', m.name + " went inside " + a.name + "'s mouth!");
        b.boost(a, { atk: 2, def: 2, spa: 2, spd: 2, spe: 2 }, a, 'Commander');
    } }, 'Tatsugiri hides in an ally Dondozo (cannot act or be hit); Dondozo gets +2 in every stat; Order Up reads the Tatsugiri forme');
    def('imposter', 'engine', { onSwitchIn(b, m) {
        if (m.transformed) return;
        const foes = b.sides[1 - m.side].active; const t = foes[b.activeSlots - 1 - m.slot];
        if (!t || t.fainted || !b.transformInto(m, t)) return;
        const h = HOOKS[b.abilityKey(m)]; if (h && h.onSwitchIn) h.onSwitchIn(b, m);
    } }, 'transforms into the opposite Pokemon on entry');
    def('illusion', 'engine', null, 'disguised as the last party member until hit by a damaging move or it leaves the field (engine _setupIllusion / _breakIllusion; the UI shows the disguise)');
    def('receiver', 'engine', null, "copies a fainted ally's ability (engine _receiver)");
    def('symbiosis', 'engine', null, 'passes its item to an ally whose item was used up (engine _symbiosis)');
    def('cudchew', 'engine', null, 'eats its Berry again at the end of the next turn (engine residual)');
    def('forecast', 'engine', null, 'Castform follows the weather (engine _updateFormAbilities)');
    def('mimicry', 'engine', null, 'type follows the terrain (engine _updateFormAbilities)');
    def('hungerswitch', 'engine', null, 'Morpeko alternates Full Belly / Hangry after every turn (engine residual); Aura Wheel changes type');
    def('zerotohero', 'engine', null, 'Palafin becomes Hero Form when it switches out (engine _leaveFieldCleanup)');
    def('specialorder', 'engine', { onSwitchIn(b, m) { b.boost(m, { spa: 1 }, m, 'Special Order'); } }, 'the data gives no size: +1 Sp. Atk on entry is an assumption');
    def('stancechange', 'engine', { onBeforeMove(b, m, info) {
        if (!/^Aegislash/.test(m.baseRec.Name) || m.transformed) return;
        if (info.key === 'kingsshield') { if (m.formeKey === 'blade') { b._revertForme(m); b.addLog('ability', m.name + ' changed to Shield Forme!', { mon: m.uid, forme: m.baseRec.Name }); } }
        else if (!info.isStatus && m.formeKey !== 'blade' && b.changeForme(m, 'Aegislash-Blade')) { m.formeKey = 'blade'; b.addLog('ability', m.name + ' changed to Blade Forme!', { mon: m.uid, forme: 'Aegislash-Blade' }); }
    } }, 'Blade Forme when it attacks, Shield Forme with King\'s Shield; reverts when it leaves the field');
    def('simple', 'engine', null, 'doubles its own stat stage changes (engine boost())');

    def('corrosion', 'engine', null, 'can poison Poison/Steel types (engine statusBlocker)');
    def('waterbubble', 'engine', null, 'burn immunity (engine); Water x2 / Fire x0.5 from BattleCalc');

    // ===================== full-roster pass: every remaining ability in abilities.json =====================
    const on = (key, hooks, note) => def(key, 'engine', hooks, note);
    const flag = (keys, note) => keys.split(',').forEach((k) => def(k.trim(), 'engine', null, note));
    calc('battery,powerspot,galvanize,normalize,icescales,neuroforce,prismarmor,shadowshield,rockypayload,wonderguard,swordofruin,beadsofruin,tabletsofruin,vesselofruin', 'damage rule in BattleCalc');
    passive('ballfetch,honeygather', 'only matters outside battle');
    flag('teravolt,turboblaze', 'ignores BREAKABLE target abilities (engine defAbilityKey)');
    flag('airlock', 'weather suppressed (engine effectiveWeather)');
    ['icescales', 'wonderguard', 'wellbakedbody', 'windrider', 'punkrock', 'dazzling', 'pastelveil', 'fullmetalbody', 'mindseye', 'goodasgold', 'terashell', 'iceface', 'flowergift', 'comatose'].forEach((k) => BREAKABLE.add(k));
    STAT_DROP_BLOCK.fullmetalbody = 'all'; STAT_DROP_BLOCK.mindseye = ['acc'];
    STATUS_IMMUNE.pastelveil = ['psn', 'tox']; STATUS_IMMUNE.comatose = 'all';
    flag('fullmetalbody', 'engine boost()'); flag('comatose', 'cannot gain other statuses (engine statusBlocker)'); flag('pastelveil', 'protects the side from poison (engine statusBlocker)');
    flag('serenegrace', 'doubles secondary effect chances (engine _applyEffectBlock)');
    flag('tintedlens,steelworker,darkaura,aurabreak,flareboost,defeatist,gorillatactics,hadronengine,orichalcumpulse,flowergift,mindseye,deltastream,terashell', 'damage / stat modifier applied by the bridge adjuster');
    flag('victorystar', 'accuracy x1.1 for the side (engine)');
    flag('propellertail', 'ignores redirection (engine _redirect)');
    flag('dazzling', 'blocks priority moves aimed at the side (engine)');
    flag('arenatrap,magnetpull', 'traps foes (engine _isTrapped)');
    flag('neutralizinggas', 'suppresses all other abilities (engine _refreshGas)');
    flag('myceliummight', 'status moves act last in their bracket and ignore target abilities (engine)');
    flag('quickdraw', '30% chance to act first in its bracket (engine)');
    flag('truant', 'acts only every other turn (engine _beforeMove)');
    flag('dancer', 'copies Dance moves (engine _useMove)');
    flag('soulheart', 'Sp. Atk +1 on every faint (engine faint)');
    flag('poisonpuppeteer', 'targets it poisons are also confused (engine setStatus)');
    flag('forewarn', 'announces the strongest foe move on entry');
    on('forewarn', { onSwitchIn(b, m) { const all = []; b.foesOf(m).forEach((f) => f.moves.forEach((x) => all.push(x.rec))); all.sort((a, c) => (c.power || 0) - (a.power || 0)); if (all[0]) b.addLog('ability', m.name + "'s Forewarn alerted it to " + all[0].name + '!'); } });
    on('triage', { onModifyPriority(b, m, info, pri) { return (info.eff.drain || info.eff.heal || info.tags.includes('Healing')) ? pri + 3 : pri; } });
    on('mistysurge', { onSwitchIn(b, m) { b.setTerrain('misty', 5, m); } });
    on('orichalcumpulse', { onSwitchIn(b, m) { b.setWeather('sun', 5, m); } }, 'sets sun; Attack x4/3 from the bridge');
    on('hadronengine', { onSwitchIn(b, m) { b.setTerrain('electric', 5, m); } }, 'sets Electric Terrain; Sp. Atk x4/3 from the bridge');
    const primal = (key, w, text) => on(key, { onSwitchIn(b, m) { b.setPrimalWeather(w, key, text); } }, 'primal weather lasting while a holder is on the field');
    primal('desolateland', 'sun', 'The sunlight turned extremely harsh!'); primal('primordialsea', 'rain', 'A heavy rain began to fall!'); primal('deltastream', 'strongwinds', 'Mysterious strong winds are protecting Flying types!');
    const paradox = (key, note) => on(key, { onSwitchIn(b, m) { b._updateParadox(m); } }, note);
    paradox('protosynthesis', 'boost in sun or with Booster Energy'); paradox('quarkdrive', 'boost on Electric Terrain or with Booster Energy');
    const onceBoost = (key, ch) => on(key, { onSwitchIn(b, m) { m.once = m.once || {}; if (m.once[key]) return; m.once[key] = true; b.boost(m, ch, m, m.ability); } });
    onceBoost('intrepidsword', { atk: 1 }); onceBoost('dauntlessshield', { def: 1 });
    on('embodyaspect', { onSwitchIn(b, m) {
        if (!m.terastallized && !m.ogerponTera) return;
        const ik = b.itemKey(m), n = m.baseRec.Name;
        const stat = (ik === 'wellspringmask' || /Wellspring/i.test(n)) ? 'spd'
            : (ik === 'hearthflamemask' || /Hearthflame/i.test(n)) ? 'atk'
            : (ik === 'cornerstonemask' || /Cornerstone/i.test(n)) ? 'def'
            : 'spe';
        b.boost(m, { [stat]: 1 }, m, 'Embody Aspect');
    } });
    on('beastboost', { onKo(b, u) { const best = ['atk', 'def', 'spa', 'spd', 'spe'].reduce((a, k) => (u.stats[k] > u.stats[a] ? k : a), 'atk'); b.boost(u, { [best]: 1 }, u, 'Beast Boost'); } });
    on('chillingneigh', { onKo(b, u) { b.boost(u, { atk: 1 }, u, 'Chilling Neigh'); } });
    on('grimneigh', { onKo(b, u) { b.boost(u, { spa: 1 }, u, 'Grim Neigh'); } });
    const asOne = (key, stat) => on(key, { onSwitchIn(b, m) { b.addLog('ability', m.name + ' has two Abilities! Foes are too nervous to eat Berries.'); }, onKo(b, u) { b.boost(u, { [stat]: 1 }, u, u.ability); } }, 'Unnerve plus a KO boost');
    asOne('asoneglastrier', 'atk'); asOne('asonespectrier', 'spa');
    on('angershell', { onHalfHp(b, m) { b.boost(m, { atk: 1, spa: 1, spe: 1, def: -1, spd: -1 }, m, 'Anger Shell'); } });
    on('wimpout', HOOKS.emergencyexit);
    on('ironbarbs', HOOKS.roughskin);
    on('tanglinghair', HOOKS.gooey);
    on('lingeringaroma', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted && b.makesContact(user, info) && b.abilityKey(user) !== 'lingeringaroma' && b.itemKey(user) !== 'abilityshield') { user.ability = t.ability; b.addLog('ability', user.name + "'s ability became Lingering Aroma!"); b._onGainAbility(user); } } });
    on('cottondown', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub) b.allActive().filter((m) => m !== t).forEach((m) => b.boost(m, { spe: -1 }, t, 'Cotton Down')); } });
    on('steamengine', reactBoost('Steam Engine', null, (b, info, out) => out.moveType === 'Fire' || out.moveType === 'Water', { spe: 6 }));
    on('windpower', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && info.tags.includes('Wind')) { t.volatiles.charge = 2; b.addLog('ability', t.name + ' became charged!'); } } });
    on('perishbody', { onDamagingHit(b, user, t, info, out) { if (out.hitSub || user.fainted || !b.makesContact(user, info) || user.volatiles.perish) return; user.volatiles.perish = { turns: 4 }; if (!t.fainted && !t.volatiles.perish) t.volatiles.perish = { turns: 4 }; b.addLog('ability', 'Both Pokemon will faint in three turns!'); } });
    on('toxicchain', { onUserHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && b.randomChance(30, 100, 'Toxic Chain')) b.setStatus(t, 'tox', user, 'Toxic Chain', { quiet: true }); } });
    on('baddreams', { onResidual(b, m) { b.foesOf(m).forEach((f) => { if (f.status === 'slp' || b.abilityKey(f) === 'comatose') b.damage(f, Math.max(1, Math.floor(f.maxHp / 8)), f.name + ' is tormented by bad dreams', { indirect: true }); }); } });
    on('wellbakedbody', { onTryHit(b, user, t, info) { if (t === user || b.moveTypeOf(user, info.rec) !== 'Fire') return false; b.addLog('ability', t.name + "'s Well-Baked Body absorbed the fire!"); b.boost(t, { def: 2 }, t, 'Well-Baked Body', { noTriggers: true }); return true; } });
    on('windrider', { onTryHit(b, user, t, info) { if (t === user || !info.tags.includes('Wind')) return false; b.boost(t, { atk: 1 }, t, 'Wind Rider', { noTriggers: true }); return true; }, onSwitchIn(b, m) { if (b.sides[m.side].cond.tailwind) b.boost(m, { atk: 1 }, m, 'Wind Rider'); } });
    // ----- form-changing abilities (main-series forme stats live in engine FORMES) -----
    on('multitype', { onSwitchIn(b, m) { b._typeFromItem(m); } }, 'type follows the held Plate');
    on('rkssystem', { onSwitchIn(b, m) { b._typeFromItem(m); } }, 'type follows the held Memory');
    on('zenmode', { onSwitchIn(b, m) { b._updateHpForme(m); }, onResidual(b, m) { b._updateHpForme(m); } });
    on('schooling', { onSwitchIn(b, m) { b._updateHpForme(m); }, onResidual(b, m) { b._updateHpForme(m); } });
    on('shieldsdown', { onSwitchIn(b, m) { b._updateHpForme(m); }, onResidual(b, m) { b._updateHpForme(m); } });
    on('powerconstruct', { onResidual(b, m) { if (!/^Zygarde/.test(m.baseRec.Name) || m.formeKey === 'complete' || m.hp > m.maxHp / 2) return; const oldHp = m.hp, oldMax = m.maxHp; if (b.changeForme(m, 'Zygarde-Complete', { permanent: true })) { m.formeKey = 'complete'; m.hp = Math.min(m.maxHp, oldHp + (m.maxHp - oldMax)); b.addLog('ability', m.name + ' changed into its Complete Forme!', { mon: m.uid, forme: 'Zygarde-Complete' }); } } });
    flag('gulpmissile', 'Surf / Dive load a prey that is spat back when Cramorant is hit (engine)');
    on('gulpmissile', { onDamagingHit(b, user, t, info, out) { const g = t.volatiles.gulp; if (out.hitSub || !g || user.fainted) return; delete t.volatiles.gulp; b._revertForme(t); b.addLog('ability', t.name + ' spat out its catch!', { mon: t.uid, forme: t.baseRec.Name }); b.damage(user, Math.max(1, Math.floor(user.maxHp / 4)), user.name + ' was hit by Gulp Missile', { indirect: true }); if (!user.fainted) { if (g === 'pikachu') b.setStatus(user, 'par', t, 'Gulp Missile', { quiet: true }); else b.boost(user, { def: -1 }, t, 'Gulp Missile'); } } });
    flag('iceface', 'blocks the first physical hit; restored by snow (engine _dealMoveDamage)');
    on('iceface', { onSwitchIn(b, m) { if (['snow', 'hail'].includes(b.effectiveWeather()) && m.once && m.once.iceBroken) { m.once.iceBroken = false; b._revertForme(m); b.addLog('ability', m.name + "'s Ice Face was restored!", { mon: m.uid, forme: m.speciesRec.Name }); } } });
    on('terashift', { onSwitchIn(b, m) { if (/^Terapagos/.test(m.baseRec.Name) && !m.formeKey && b.changeForme(m, 'Terapagos-Terastal', { permanent: true })) { m.formeKey = 'terastal'; m.ability = 'Tera Shell'; b.addLog('ability', m.name + ' transformed!', { mon: m.uid, forme: 'Terapagos-Terastal', ability: 'Tera Shell' }); } } });
    on('teraformzero', { onSwitchIn(b, m) { b.field.weather = null; b.field.terrain = null; b.field.primal = null; b.addLog('ability', m.name + ' eliminated all weather and terrain!'); } });
    on('powerofalchemy', null, "copies a fainted ally's ability (engine _receiver)");

    // Whatever an ability hook logs (weather, stat drop, heal ...) is tagged with its owner, for the on-field banner.
    const idOf = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    Object.keys(HOOKS).forEach((key) => {
        const wrapped = {};
        Object.keys(HOOKS[key]).forEach((hook) => {
            const fn = HOOKS[key][hook];
            wrapped[hook] = typeof fn !== 'function' ? fn : function (b, ...args) {
                const before = b && b.log ? b.log.length : -1;
                const out = fn.call(this, b, ...args);
                if (before >= 0 && b.log.length > before) {
                    const m = args.find((a) => a && a.uid !== undefined && idOf(a.ability) === key);
                    const first = m && b.log.slice(before).find((e) => e.kind !== 'rng');
                    if (first) first.pop = { side: m.side, name: m.name, ability: m.ability };
                }
                return out;
            };
        });
        HOOKS[key] = wrapped;
    });

    return { NO_COPY, NO_SUPPRESS, HOOKS, STATUS, STAT_DROP_BLOCK, STATUS_IMMUNE, BREAKABLE, ABSORB, POWDER, REFLECTABLE };
});
