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
    const FIGY = ['figyberry', 'wikiberry', 'magoberry', 'aguavberry', 'iapapaberry'], PINCH = ['lansatberry', 'starfberry', 'micleberry'];
    function pinch(b, m, k, ripen) {
        if (STAT_BERRY[k]) b.boost(m, { [STAT_BERRY[k]]: ripen }, m, 'Berry');
        else if (k === 'starfberry') { const ks = ['atk', 'def', 'spa', 'spd', 'spe'].filter((x) => m.boosts[x] < 6); if (ks.length) b.boost(m, { [ks[b.random(ks.length, 'Starf Berry stat')]]: 2 * ripen }, m, 'Starf Berry'); }
        else if (k === 'lansatberry') { m.critStage = Math.max(m.critStage, 2); b.addLog('item', m.name + ' is getting pumped!'); }
        else if (k === 'micleberry') { m.volatiles.micle = true; b.addLog('item', m.name + "'s next move is more accurate!"); }
    }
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
        else if (FIGY.includes(k) && m.hp <= m.maxHp / (b.abilityKey(m) === 'gluttony' ? 2 : 4)) { eaten(b, m); b.heal(m, Math.floor(m.maxHp / 3) * ripen, m.name + ' restored HP with its Berry'); }
        else if ((STAT_BERRY[k] || PINCH.includes(k)) && m.hp <= m.maxHp / (b.abilityKey(m) === 'gluttony' ? 2 : 4)) { eaten(b, m); pinch(b, m, k, ripen); }
        else if (k === 'berserkgene') { b.consumeItem(m, 'used'); b.boost(m, { atk: 2 }, m, 'Berserk Gene'); b._applyConfusion(m, m, true); }
        else if (k === 'roomservice' && b.field.trickRoom && m.boosts.spe > -6) { b.consumeItem(m, 'used'); b.boost(m, { spe: -1 }, m, 'Room Service'); }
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
        else if (FIGY.includes(k)) b.heal(m, Math.floor(m.maxHp / 3) * ripen, m.name + ' restored HP with its Berry');
        else if (STAT_BERRY[k] || PINCH.includes(k)) pinch(b, m, k, ripen);
        else if (k === 'starfberry_') { const ks = ['atk', 'def', 'spa', 'spd', 'spe'].filter((x) => m.boosts[x] < 6); if (ks.length) b.boost(m, { [ks[b.random(ks.length, 'Starf Berry stat')]]: 2 * ripen }, m, 'Starf Berry'); }
        return true;
    }

    // ===================== full-roster pass: every remaining item in items.json =====================
    const eng = (keys, note) => many(keys, 'engine', note);
    const gemTypes = 'normal,fire,water,electric,grass,ice,fighting,poison,ground,flying,psychic,bug,rock,ghost,dragon,dark,steel,fairy'.split(',');
    gemTypes.forEach((ty) => def(ty + 'gem', 'engine', { onUserHit(b, user, t, info, out) { if (!out.hitSub && String(out.moveType).toLowerCase() === ty) b.consumeItem(user, 'used'); } }, 'x1.3 once for a ' + ty + ' move'));
    many('flameplate,splashplate,zapplate,meadowplate,icicleplate,fistplate,toxicplate,earthplate,skyplate,mindplate,insectplate,stoneplate,spookyplate,dracoplate,dreadplate,ironplate,pixieplate,seaincense,waveincense,roseincense,rockincense,oddincense,eviolite,wellspringmask,hearthflamemask,cornerstonemask', 'calc', 'applied by BattleCalc');
    eng('adamantorb,adamantcrystal,lustrousorb,lustrousglobe,griseousorb,griseouscore,souldew,pinkbow,polkadotbow,thickclub,deepseatooth,deepseascale,metalpowder,punchingglove', 'species / move-class boost via the bridge adjuster');
    eng('bugmemory,darkmemory,dragonmemory,electricmemory,fairymemory,fightingmemory,firememory,flyingmemory,ghostmemory,grassmemory,groundmemory,icememory,poisonmemory,psychicmemory,rockmemory,steelmemory,watermemory', 'RKS System / Multi-Attack type');
    eng('burndrive,chilldrive,dousedrive,shockdrive', 'Techno Blast type (BattleCalc)');
    eng('quickpowder', 'Ditto Speed x2 (engine effectiveSpeed)'); eng('machobrace,powerweight,powerbracer,powerbelt,powerlens,powerband,poweranklet', 'Speed x0.5 (engine effectiveSpeed)');
    eng('laggingtail,fullincense', 'acts last in its priority bracket'); eng('laxincense', 'accuracy vs holder x0.9'); eng('razorclaw,luckypunch', 'critical-hit stage');
    eng('razorfang', '10% flinch (as King’s Rock)'); HOOKS.razorfang = HOOKS.kingsrock;
    eng('boosterenergy', 'activates Protosynthesis / Quark Drive'); eng('blunderpolicy', 'Speed +2 on a miss'); eng('covertcloak', 'blocks secondary effects');
    eng('abilityshield', 'ability cannot be changed, suppressed or ignored'); eng('safetygoggles', 'blocks powder moves and weather chip'); eng('heavydutyboots', 'ignores entry hazards');
    eng('loadeddice', 'multi-hit moves hit 4-5 times'); eng('powerherb', 'skips one charge turn'); eng('gripclaw', 'binding lasts 7 turns'); eng('ringtarget', 'removes the holder’s type immunities');
    eng('utilityumbrella', 'holder ignores sun and rain damage modifiers'); eng('custapberry', 'acts first at 1/4 HP'); eng('mentalherb', 'frees from move-binding effects');
    def('blacksludge', 'engine', { onResidual(b, m) { if (b.hasType(m, 'Poison')) b.heal(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' restored a little HP using its Black Sludge'); else b.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' was hurt by its Black Sludge', { indirect: true }); } });
    def('stickybarb', 'engine', { onResidual(b, m) { b.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' was hurt by its Sticky Barb', { indirect: true }); }, onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !user.fainted && (!user.item || user.itemConsumed) && b.makesContact(user, info)) { user.item = t.item; user.itemConsumed = false; t.item = ''; b.addLog('item', 'The Sticky Barb clung to ' + user.name + '!'); } } });
    const typeBoost = (key, type, stat) => def(key, 'engine', { onDamagingHit(b, user, t, info, out) { if (!out.hitSub && !t.fainted && out.moveType === type && t.boosts[stat] < 6) { b.consumeItem(t, 'used'); b.boost(t, { [stat]: 1 }, t, key === 'snowball' ? 'Snowball' : t.lastItem, { noTriggers: true }); } } });
    typeBoost('snowball', 'Ice', 'atk'); typeBoost('absorbbulb', 'Water', 'spa'); typeBoost('cellbattery', 'Electric', 'atk'); typeBoost('luminousmoss', 'Water', 'spd');
    def('throatspray', 'engine', { onUserAfterMove(b, user, info) { if (info.sound && !user.fainted && user.boosts.spa < 6) { b.consumeItem(user, 'used'); b.boost(user, { spa: 1 }, user, 'Throat Spray'); } } });
    const hitBerry = (key, cat, fn) => def(key, 'engine', { onDamagingHit(b, user, t, info, out) { if (out.hitSub || !b.canEatBerry(t) || (cat && info.rec.damage_class !== cat) || (key === 'enigmaberry' && !(out.typeMod > 1)) || (key !== 'jabocaberry' && key !== 'rowapberry' && t.fainted)) return; b.consumeItem(t, 'eaten'); fn(b, user, t); } });
    hitBerry('enigmaberry', null, (b, u, t) => b.heal(t, Math.max(1, Math.floor(t.maxHp / 4)), t.name + ' restored HP with its Enigma Berry'));
    hitBerry('jabocaberry', 'Physical', (b, u, t) => { if (!u.fainted) b.damage(u, Math.max(1, Math.floor(u.maxHp / 8)), u.name + ' was hurt by a Jaboca Berry', { indirect: true }); });
    hitBerry('rowapberry', 'Special', (b, u, t) => { if (!u.fainted) b.damage(u, Math.max(1, Math.floor(u.maxHp / 8)), u.name + ' was hurt by a Rowap Berry', { indirect: true }); });
    hitBerry('keeberry', 'Physical', (b, u, t) => b.boost(t, { def: 1 }, t, 'Kee Berry', { noTriggers: true }));
    hitBerry('marangaberry', 'Special', (b, u, t) => b.boost(t, { spd: 1 }, t, 'Maranga Berry', { noTriggers: true }));
    eng('figyberry,wikiberry,magoberry,aguavberry,iapapaberry', 'heal 1/3 at 1/4 HP'); eng('liechiberry,ganlonberry,salacberry,petayaberry,apicotberry,lansatberry,starfberry,micleberry,berserkgene', 'pinch / entry effect (Items.update)');
    const SWITCH = { onSwitchIn(b, m) { update(b, m); } };
    def('berserkgene', 'engine', SWITCH, 'Attack +2 and confusion');
    def('roomservice', 'engine', SWITCH, 'Speed -1 under Trick Room');
    eng('ejectpack', 'switches out after a stat drop');

    // out-of-battle and unsupported-mechanic items are listed so nothing is silently unknown
    const PASSIVE_REASON = [[/ z$|ium z$/i, 'Z-Moves are not a mechanic of this simulator'], [/sweet$|apple$|teapot|teacup|scroll of|alloy$|stone$|fossil|scarf$|incense$|pot$|sachet|sweet|dream$|upgrade|disc$|coat$|cloth$|scale$|reaper|protector|electirizer|magmarizer|oval/i, 'evolution / contest item'], [/./, 'no in-battle effect in this format']];
    function passiveNote(name) { return PASSIVE_REASON.find((x) => x[0].test(name))[1]; }
    'redorb,blueorb,rustedsword,rustedshield'.split(',').forEach((k) => def(k, 'passive', null, 'the alternate forme is chosen as its own species entry'));
    many('redorb,blueorb', 'engine', 'Primal Reversion orb for Groudon / Kyogre');
    many('gengarite,gardevoirite,ampharosite,venusaurite,charizarditex,charizarditey,blastoisinite,mewtwonitex,mewtwonitey,blazikenite,medichamite,houndoominite,heracronite,aggronite,banettite,sablenite,tyranitarite,abomasite,scizorite,pinsirite,aerodactylite,lucarionite,kangaskhanite,gyaradosite,absolite,manectite,mawilite,beedrillite,garchompite,latiasite,latiosite,swampertite,sceptilite,altarianite,galladite,audinite,metagrossite,sharpedonite,slowbronite,steelixite,glalitite,pidgeotite,diancite,cameruptite,lopunnite,salamancite,clefablite,victreebelite,starminite,dragoninite,meganiumite,feraligite,skarmorite,froslassite,heatranite,darkranite,emboarite,excadrite,scolipite,scraftinite,eelektrossite,chandelurite,chesnaughtite,delphoxite,greninjite,pyroarite,floettite,malamarite,barbaracite,dragalgite,hawluchanite,zygardite,drampanite,zeraorite,falinksite,raichunitex,raichunitey,chimechite,absolitez,staraptite,garchompitez,lucarionitez,salamencite,golurkite,meowsticite,crabominite,golisopite,magearnite,scovillainite,baxcalibrite,tatsugirinite,glimmoranite,alakazite', 'passive', 'held Mega Stone: only matters if the engine resolves a Mega forme from it');
    def('aloraichiumz', 'passive', null, passiveNote("Aloraichium Z"));
    def('amuletcoin', 'passive', null, passiveNote("Amulet Coin"));
    def('berrysweet', 'passive', null, passiveNote("Berry Sweet"));
    def('bluescarf', 'passive', null, passiveNote("Blue Scarf"));
    def('buginiumz', 'passive', null, passiveNote("Buginium Z"));
    def('cleansetag', 'passive', null, passiveNote("Cleanse Tag"));
    def('cloversweet', 'passive', null, passiveNote("Clover Sweet"));
    def('darkiniumz', 'passive', null, passiveNote("Darkinium Z"));
    def('decidiumz', 'passive', null, passiveNote("Decidium Z"));
    def('destinyknot', 'passive', null, passiveNote("Destiny Knot"));
    def('dragoniumz', 'passive', null, passiveNote("Dragonium Z"));
    def('dubiousdisc', 'passive', null, passiveNote("Dubious Disc"));
    def('eeviumz', 'passive', null, passiveNote("Eevium Z"));
    def('electirizer', 'passive', null, passiveNote("Electirizer"));
    def('electriumz', 'passive', null, passiveNote("Electrium Z"));
    def('everstone', 'passive', null, passiveNote("Everstone"));
    def('expshare', 'passive', null, passiveNote("Exp. Share"));
    def('fairiumz', 'passive', null, passiveNote("Fairium Z"));
    def('fightiniumz', 'passive', null, passiveNote("Fightinium Z"));
    def('firiumz', 'passive', null, passiveNote("Firium Z"));
    def('flowersweet', 'passive', null, passiveNote("Flower Sweet"));
    def('flyiniumz', 'passive', null, passiveNote("Flyinium Z"));
    def('ghostiumz', 'passive', null, passiveNote("Ghostium Z"));
    def('grassiumz', 'passive', null, passiveNote("Grassium Z"));
    def('greenscarf', 'passive', null, passiveNote("Green Scarf"));
    def('groundiumz', 'passive', null, passiveNote("Groundium Z"));
    def('iciumz', 'passive', null, passiveNote("Icium Z"));
    def('inciniumz', 'passive', null, passiveNote("Incinium Z"));
    def('kommoniumz', 'passive', null, passiveNote("Kommonium Z"));
    def('lovesweet', 'passive', null, passiveNote("Love Sweet"));
    def('luckincense', 'passive', null, passiveNote("Luck Incense"));
    def('luckyegg', 'passive', null, passiveNote("Lucky Egg"));
    def('lunaliumz', 'passive', null, passiveNote("Lunalium Z"));
    def('lycaniumz', 'passive', null, passiveNote("Lycanium Z"));
    def('magmarizer', 'passive', null, passiveNote("Magmarizer"));
    def('marshadiumz', 'passive', null, passiveNote("Marshadium Z"));
    def('mewniumz', 'passive', null, passiveNote("Mewnium Z"));
    def('mimikiumz', 'passive', null, passiveNote("Mimikium Z"));
    def('normaliumz', 'passive', null, passiveNote("Normalium Z"));
    def('pikaniumz', 'passive', null, passiveNote("Pikanium Z"));
    def('pikashuniumz', 'passive', null, passiveNote("Pikashunium Z"));
    def('pinkscarf', 'passive', null, passiveNote("Pink Scarf"));
    def('poisoniumz', 'passive', null, passiveNote("Poisonium Z"));
    def('primariumz', 'passive', null, passiveNote("Primarium Z"));
    def('protector', 'passive', null, passiveNote("Protector"));
    def('psychiumz', 'passive', null, passiveNote("Psychium Z"));
    def('pureincense', 'passive', null, passiveNote("Pure Incense"));
    def('reapercloth', 'passive', null, passiveNote("Reaper Cloth"));
    def('redscarf', 'passive', null, passiveNote("Red Scarf"));
    def('ribbonsweet', 'passive', null, passiveNote("Ribbon Sweet"));
    def('rockiumz', 'passive', null, passiveNote("Rockium Z"));
    def('smokeball', 'passive', null, passiveNote("Smoke Ball"));
    def('snorliumz', 'passive', null, passiveNote("Snorlium Z"));
    def('solganiumz', 'passive', null, passiveNote("Solganium Z"));
    def('soothebell', 'passive', null, passiveNote("Soothe Bell"));
    def('starsweet', 'passive', null, passiveNote("Star Sweet"));
    def('steeliumz', 'passive', null, passiveNote("Steelium Z"));
    def('strawberrysweet', 'passive', null, passiveNote("Strawberry Sweet"));
    def('tapuniumz', 'passive', null, passiveNote("Tapunium Z"));
    def('ultranecroziumz', 'passive', null, passiveNote("Ultranecrozium Z"));
    def('wateriumz', 'passive', null, passiveNote("Waterium Z"));
    def('yellowscarf', 'passive', null, passiveNote("Yellow Scarf"));
    def('belueberry', 'passive', null, passiveNote("Belue Berry"));
    def('blukberry', 'passive', null, passiveNote("Bluk Berry"));
    def('cornnberry', 'passive', null, passiveNote("Cornn Berry"));
    def('durinberry', 'passive', null, passiveNote("Durin Berry"));
    def('goldennanabberry', 'passive', null, passiveNote("Golden Nanab Berry"));
    def('goldenpinapberry', 'passive', null, passiveNote("Golden Pinap Berry"));
    def('goldenrazzberry', 'passive', null, passiveNote("Golden Razz Berry"));
    def('grepaberry', 'passive', null, passiveNote("Grepa Berry"));
    def('hondewberry', 'passive', null, passiveNote("Hondew Berry"));
    def('hopoberry', 'passive', null, passiveNote("Hopo Berry"));
    def('kelpsyberry', 'passive', null, passiveNote("Kelpsy Berry"));
    def('magostberry', 'passive', null, passiveNote("Magost Berry"));
    def('nanabberry', 'passive', null, passiveNote("Nanab Berry"));
    def('nomelberry', 'passive', null, passiveNote("Nomel Berry"));
    def('pamtreberry', 'passive', null, passiveNote("Pamtre Berry"));
    def('pinapberry', 'passive', null, passiveNote("Pinap Berry"));
    def('pomegberry', 'passive', null, passiveNote("Pomeg Berry"));
    def('qualotberry', 'passive', null, passiveNote("Qualot Berry"));
    def('rabutaberry', 'passive', null, passiveNote("Rabuta Berry"));
    def('razzberry', 'passive', null, passiveNote("Razz Berry"));
    def('silvernanabberry', 'passive', null, passiveNote("Silver Nanab Berry"));
    def('silverpinapberry', 'passive', null, passiveNote("Silver Pinap Berry"));
    def('silverrazzberry', 'passive', null, passiveNote("Silver Razz Berry"));
    def('spelonberry', 'passive', null, passiveNote("Spelon Berry"));
    def('tamatoberry', 'passive', null, passiveNote("Tamato Berry"));
    def('watmelberry', 'passive', null, passiveNote("Watmel Berry"));
    def('wepearberry', 'passive', null, passiveNote("Wepear Berry"));
    def('protectivepads', 'engine', null, 'blocks contact effects (engine makesContact)'); def('floatstone', 'engine', null, 'halves the holder weight (bridge)');
    return { HOOKS, STATUS, passiveNote, RESIST_BERRY, CURE_BERRY, update, berryEffect };
});
