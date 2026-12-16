/**
 * Held-item behavior (stage 1b). Pure logic, no DOM.
 * STATUS values: engine | calc | passive | partial | unimplemented (same meaning as in abilities.js).
 * Damage-boosting items (type boosters, Muscle Band, Wise Glasses, Expert Belt, Life Orb's x1.3, Choice stat boosts, resist-berry halving)
 * are applied by BattleCalc; this module adds everything else (consumption, healing, recoil, switching items, ...).
 * UMD: Node (require) and browser (window.Sim.Items).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'));
    else { root.Sim = root.Sim || {}; root.Sim.Items = factory(root.Sim.Data); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DataMod) {
    'use strict';
    const norm = DataMod.norm;
    const HOOKS = {}; const STATUS = {};
    const def = (k, state, hooks, note) => { if (hooks) HOOKS[k] = hooks; STATUS[k] = { state, note: note || '' }; };
    const many = (keys, state, note) => keys.split(',').forEach((k) => def(k.trim(), state, null, note));

    const RESIST_BERRY = { chilanberry: 'Normal', chopleberry: 'Fighting', cobaberry: 'Flying', colburberry: 'Dark', habanberry: 'Dragon', kasibberry: 'Ghost', kebiaberry: 'Poison', occaberry: 'Fire',
        passhoberry: 'Water', payapaberry: 'Psychic', rindoberry: 'Grass', roseliberry: 'Fairy', shucaberry: 'Ground', tangaberry: 'Bug', wacanberry: 'Electric', yacheberry: 'Ice', babiriberry: 'Steel', chartiberry: 'Rock' };
    const CURE_BERRY = { cheriberry: ['par'], chestoberry: ['slp'], pechaberry: ['psn', 'tox'], rawstberry: ['brn'], aspearberry: ['frz'] };

    // ---------- calc-only ----------
    many('blackbelt,blackglasses,charcoal,dragonfang,fairyfeather,hardstone,magnet,metalcoat,miracleseed,mysticwater,nevermeltice,poisonbarb,sharpbeak,silkscarf,silverpowder,softsand,spelltag,twistedspoon,muscleband,wiseglasses,expertbelt,lifeorb',
        'calc', 'power modifier applied by BattleCalc (Life Orb recoil is engine, see its hook)');
    many('choiceband,choicespecs,choicescarf', 'engine', 'stat boost from BattleCalc; move lock in the engine');
    many('bigroot', 'engine', 'drain x1.3 in the engine');
    many('ironball', 'engine', 'Speed x0.5 from BattleCalc; grounds the holder (engine isGrounded)');
    many('airballoon', 'engine', 'Ground immunity from isGrounded/BattleCalc; pops when hit');
    many('assaultvest', 'engine', 'Sp. Def x1.5 via the bridge adjuster (missing in BattleCalc); blocks status moves (engine)');
    many('shedshell', 'engine', 'ignores trapping (engine)'); many('lightclay', 'engine', 'screens last 8 turns (engine)');
    many('damprock,heatrock,icyrock,smoothrock', 'engine', 'weather lasts 8 turns (engine setWeather)'); many('terrainextender', 'engine', 'terrain lasts 8 turns (engine setTerrain)');
    many('bindingband', 'engine', 'binding damage 1/6 (engine)'); many('scopelens,leek', 'engine', 'critical-hit stage bonus (engine)');
    many('widelens,zoomlens,brightpowder', 'engine', 'accuracy modifiers (engine)'); many('quickclaw', 'engine', '20% chance to move first in its bracket (engine)');
    many('metronome', 'engine', 'consecutive-use power boost via the bridge adjuster (missing in BattleCalc)'); many('lightball', 'engine', 'Pikachu Attack/Sp. Atk x2 via the bridge adjuster (missing in BattleCalc)');
    many('normalgem', 'engine', 'Normal move x1.3 once (bridge adjuster + consumption)');
    many('mentalherb,whiteherb,mirrorherb,adrenalineorb', 'engine', 'see engine boost()/volatile handling');
    many('electricseed,grassyseed,mistyseed,psychicseed', 'engine', 'terrain seeds');
    many('focussash,focusband', 'engine', 'survive a KO hit (engine _dealMoveDamage)');

    // ---------- hooks ----------
    def('leftovers', 'engine', { onResidual(b, m) { b.heal(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' restored a little HP using its Leftovers'); } });
    def('flameorb', 'engine', { onResidual(b, m) { if (!m.status) b.setStatus(m, 'brn', null, 'Flame Orb', { quiet: true }); } });
    def('toxicorb', 'engine', { onResidual(b, m) { if (!m.status) b.setStatus(m, 'tox', null, 'Toxic Orb', { quiet: true }); } });
    def('rockyhelmet', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted && b.makesContact(user, info)) b.damage(user, Math.max(1, Math.floor(user.maxHp / 6)), user.name + ' was hurt by ' + t.name + "'s Rocky Helmet", { indirect: true }); } });
    def('weaknesspolicy', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && out.typeMod > 1) { b.consumeItem(t, 'used'); b.boost(t, { atk: 2, spa: 2 }, t, 'Weakness Policy', { noTriggers: true }); } } });
    def('ejectbutton', 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && b._benchOf(t.side).length) { b.consumeItem(t, 'used'); b.selfSwitches.push({ mon: t, pass: false }); } } });
    def('redcard', 'engine', { onDamagingHit(b, user, t, info, out) { if (out.hitSub || t.fainted || user.fainted || !b._benchOf(user.side).length) return; const k = b.abilityKey(user); if (k === 'suctioncups' || k === 'guarddog') return; b.consumeItem(t, 'used'); b.addLog('item', t.name + ' held up its Red Card against ' + user.name + '!'); b._forceOut(user); } });
    HOOKS.airballoon = { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && t.item && !t.itemConsumed) { b.consumeItem(t, 'popped'); } } };
    def('shellbell', 'engine', { onUserAfterMove(b, user, info, total) { if (total > 0) b.heal(user, Math.max(1, Math.floor(total / 8)), user.name + ' restored HP with its Shell Bell'); } });
    HOOKS.lifeorb = { onUserAfterMove(b, user, info, total) { if (total > 0 && b.abilityKey(user) !== 'sheerforce') b.damage(user, Math.max(1, Math.floor(user.maxHp / 10)), user.name + ' lost some of its HP (Life Orb)', { indirect: true }); } };
    STATUS.lifeorb = { state: 'engine', note: 'x1.3 damage from BattleCalc, 1/10 HP recoil in the engine' };
    def('kingsrock', 'engine', { onUserHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && !t.movedThisTurn && info.eff.flinch == null && b.randomChance(10, 100, "King's Rock")) t.volatiles.flinch = true; } });
    many('rockyhelmet_', 'passive', '');
    delete STATUS['rockyhelmet_'];
    ['electricseed', 'grassyseed', 'mistyseed', 'psychicseed'].forEach((k) => { HOOKS[k] = { onSwitchIn(b, m) { b._terrainSeed(m); } }; });

    // resist berries are consumed when they weakened a super-effective hit (BattleCalc applies the x0.5)
    Object.keys(RESIST_BERRY).forEach((k) => {
        def(k, 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && out.moveType === RESIST_BERRY[k] && (out.typeMod > 1 || k === 'chilanberry')) { b.consumeItem(t, 'eaten'); if (b.abilityKey(t) === 'cheekpouch') b.heal(t, Math.max(1, Math.floor(t.maxHp / 3)), t.name + ' restored HP (Cheek Pouch)'); } } },
            'x0.5 damage from BattleCalc; consumed here');
    });

    // ---------- berries / herbs that react to HP, status or volatiles (called by engine._itemUpdate) ----------
    function eaten(b, m) { b.consumeItem(m, 'eaten'); if (b.abilityKey(m) === 'cheekpouch') b.heal(m, Math.max(1, Math.floor(m.maxHp / 3)), m.name + ' restored HP (Cheek Pouch)'); }
    function update(b, m) {
        if (m.fainted || !b.itemActive(m)) return;
        const k = norm(m.item); const ripen = b.abilityKey(m) === 'ripen' ? 2 : 1;
        if (/berry$/.test(k) && !b.canEatBerry(m)) return;
        if (k === 'sitrusberry' && m.hp <= m.maxHp / 2) { eaten(b, m); b.heal(m, Math.floor(m.maxHp / 4) * ripen, m.name + ' restored HP with its Sitrus Berry'); }
        else if (k === 'oranberry' && m.hp <= m.maxHp / 2) { eaten(b, m); b.heal(m, 10 * ripen, m.name + ' restored HP with its Oran Berry'); }
        else if (CURE_BERRY[k] && CURE_BERRY[k].includes(m.status)) { eaten(b, m); b.cureStatus(m, m.name + "'s " + 'berry cured its status!'); }
        else if (k === 'lumberry' && (m.status || m.volatiles.confusion)) { eaten(b, m); if (m.status) b.cureStatus(m, m.name + "'s Lum Berry cured its status!"); delete m.volatiles.confusion; }
        else if (k === 'persimberry' && m.volatiles.confusion) { eaten(b, m); delete m.volatiles.confusion; b.addLog('item', m.name + ' snapped out of its confusion!'); }
        else if (k === 'leppaberry') { const mv = m.moves.find((x) => x.pp === 0); if (mv) { eaten(b, m); mv.pp = Math.min(mv.maxPp, 10 * ripen); b.addLog('item', m.name + "'s " + mv.name + ' regained PP!'); } }
        else if (k === 'mentalherb') {
            const v = m.volatiles; const keys = ['infatuation', 'taunt', 'encore', 'torment', 'disable'].filter((x) => v[x]);
            if (keys.length) { keys.forEach((x) => { delete v[x]; }); b.consumeItem(m, 'used'); b.addLog('item', m.name + ' shook off the move-binding effect!'); }
        }
    }
    many('sitrusberry,oranberry,lumberry,persimberry,leppaberry,cheriberry,chestoberry,pechaberry,rawstberry,aspearberry', 'engine', 'eaten by Items.update (Unnerve and Klutz respected)');

    const STAT_BERRY = { liechiberry: 'atk', ganlonberry: 'def', salacberry: 'spe', petayaberry: 'spa', apicotberry: 'spd' };
    /** Applies a Berry's effect to `m` without consuming anything (Teatime, Bug Bite, Pluck, Fling, Cud Chew). Ripen doubles it. */
    function berryEffect(b, m, k) {
        const ripen = b.abilityKey(m) === 'ripen' ? 2 : 1;
        if (b.abilityKey(m) === 'cheekpouch') b.heal(m, Math.max(1, Math.floor(m.maxHp / 3)), m.name + ' restored HP (Cheek Pouch)');
        if (k === 'sitrusberry') b.heal(m, Math.floor(m.maxHp / 4) * ripen, m.name + ' restored HP with its Sitrus Berry');
        else if (k === 'oranberry') b.heal(m, 10 * ripen, m.name + ' restored HP with its Oran Berry');
        else if (CURE_BERRY[k]) { if (CURE_BERRY[k].includes(m.status)) b.cureStatus(m, m.name + "'s berry cured its status!"); }
        else if (k === 'lumberry') { if (m.status) b.cureStatus(m, m.name + "'s Lum Berry cured its status!"); delete m.volatiles.confusion; }
        else if (k === 'persimberry') { if (m.volatiles.confusion) { delete m.volatiles.confusion; b.addLog('item', m.name + ' snapped out of its confusion!'); } }
        else if (k === 'leppaberry') { const mv = m.moves.find((x) => x.pp < x.maxPp); if (mv) { mv.pp = Math.min(mv.maxPp, mv.pp + 10 * ripen); b.addLog('item', m.name + "'s " + mv.name + ' regained PP!'); } }
        else if (STAT_BERRY[k]) b.boost(m, { [STAT_BERRY[k]]: ripen }, m, 'Berry');
        else if (k === 'starfberry') { const ks = ['atk', 'def', 'spa', 'spd', 'spe'].filter((x) => m.boosts[x] < 6); if (ks.length) b.boost(m, { [ks[b.random(ks.length, 'Starf Berry stat')]]: 2 * ripen }, m, 'Starf Berry'); }
        return true;
    }

    // items that appear in Champions play but whose mechanics are not implemented
    def('fling_', 'passive', null, ''); delete STATUS.fling_;
    return { HOOKS, STATUS, RESIST_BERRY, CURE_BERRY, update, berryEffect };
});
