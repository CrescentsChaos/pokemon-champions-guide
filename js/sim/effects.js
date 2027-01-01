/**
 * Hand-written move metadata for things moves.json does NOT describe in `effects`
 * (targeting, field/side/volatile effects, protection exceptions...).
 * Rule: moves.json `effects` is authoritative where it speaks; this table only fills gaps.
 * Keys are normalized move names. Stage 1a seeds the mechanics the engine implements;
 * stage 1b completes it for every move in the Champions pools (see docs/sim-coverage.md).
 * UMD: Node (require) and browser (window.Sim.Effects).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.Effects = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    /*
     * target: normal | self | adjacentAlly | allAdjacentFoes | allAdjacent | allySide | foeSide | field | randomNormal
     * Spread targets also come from moves.json tags ("All Opponents" / "All Pokemon").
     */
    const HAND = {
        // --- field / side ---
        tailwind: { target: 'allySide', side: 'tailwind', turns: 4 },
        reflect: { target: 'allySide', side: 'reflect', turns: 5 },
        lightscreen: { target: 'allySide', side: 'lightScreen', turns: 5 },
        auroraveil: { target: 'allySide', side: 'auroraVeil', turns: 5, requires: 'snow' },
        sunnyday: { target: 'field', weather: 'sun', turns: 5 },
        raindance: { target: 'field', weather: 'rain', turns: 5 },
        sandstorm: { target: 'field', weather: 'sand', turns: 5 },
        snowscape: { target: 'field', weather: 'snow', turns: 5 },
        hail: { target: 'field', weather: 'hail', turns: 5 },
        electricterrain: { target: 'field', terrain: 'electric', turns: 5 },
        grassyterrain: { target: 'field', terrain: 'grassy', turns: 5 },
        mistyterrain: { target: 'field', terrain: 'misty', turns: 5 },
        psychicterrain: { target: 'field', terrain: 'psychic', turns: 5 },
        trickroom: { target: 'field', room: 'trickRoom', turns: 5, toggle: true },
        gravity: { target: 'field', room: 'gravity', turns: 5 },
        wonderroom: { target: 'field', room: 'wonderRoom', turns: 5, toggle: true },
        magicroom: { target: 'field', room: 'magicRoom', turns: 5, toggle: true },
        stealthrock: { target: 'foeSide', hazard: 'stealthRock' },
        spikes: { target: 'foeSide', hazard: 'spikes', max: 3 },
        toxicspikes: { target: 'foeSide', hazard: 'toxicSpikes', max: 2 },
        stickyweb: { target: 'foeSide', hazard: 'stickyWeb' },
        // --- pivots: Parting Shot hits the chosen foe (not the user); its switch-out is added in Engine.moveInfo ---
        partingshot: { target: 'normal' },
        // --- doubles support / redirection ---
        helpinghand: { target: 'adjacentAlly', volatile: 'helpingHand' },
        followme: { target: 'self', volatile: 'followMe' },
        ragepowder: { target: 'self', volatile: 'ragePowder' },
        // --- protection exceptions ---
        feint: { bypassProtect: true, breaksProtect: true },
        // --- volatiles whose rules live in the engine ---
        substitute: { target: 'self', volatile: 'substitute' },
        taunt: { target: 'normal', volatile: 'taunt' },
        encore: { target: 'normal', volatile: 'encore' },
        disable: { target: 'normal', volatile: 'disable' },
        torment: { target: 'normal', volatile: 'torment' },
        imprison: { target: 'self', volatile: 'imprison' },
        leechseed: { target: 'normal', volatile: 'leechSeed' },
        perishsong: { target: 'field', volatile: 'perish' },
        yawn: { target: 'normal', volatile: 'yawn' },
        // --- binding (partial trapping) ---
        wrap: { trap: true }, bind: { trap: true }, firespin: { trap: true }, whirlpool: { trap: true }, sandtomb: { trap: true },
        magmastorm: { trap: true }, infestation: { trap: true }, clamp: { trap: true }, snaptrap: { trap: true }, thundercage: { trap: true },
        safeguard: { target: 'allySide', side: 'safeguard', turns: 5 },
        selfdestruct: { selfDestruct: true }, explosion: { selfDestruct: true }, mistyexplosion: { selfDestruct: true },
        thunder: { accWeather: { rain: 'always', sun: 50 } }, hurricane: { accWeather: { rain: 'always', sun: 50 } }, blizzard: { accWeather: { snow: 'always', hail: 'always' } },
        bleakwindstorm: { accWeather: { rain: 'always' } }, wildboltstorm: { accWeather: { rain: 'always' } }, sandsearstorm: { accWeather: { rain: 'always' } },
        splash: { target: 'self', noop: 'But nothing happened!' }, celebrate: { target: 'self', noop: 'Congratulations!' }, holdhands: { target: 'adjacentAlly', noop: 'They held hands.' },
        populationbomb: { perHitAccuracy: true },
        tripleaxel: { perHitAccuracy: true },
        triplekick: { perHitAccuracy: true },
        // --- first-turn-only ---
        fakeout: { firstTurnOnly: true },
        firstimpression: { firstTurnOnly: true },
        // --- type quirks ---
        thunderwave: { ignoreImmunity: false },
        struggle: { target: 'randomNormal' }
    };

    // Moves that ignore Protect even though they hit a target (not derivable from moves.json).
    const BYPASS_PROTECT = new Set(['feint', 'shadowforce', 'phantomforce', 'hyperspacefury', 'hyperspacehole', 'mightycleave']);

    // Ability/item hooks (stage 1b fills these; the engine already calls them).
    const ABILITY_HOOKS = {};
    const ITEM_HOOKS = {};

    // Items whose rules the engine owns in 1a (move legality / Mega). Everything else is logged "unimplemented".
    const IMPLEMENTED_ITEMS = new Set(['choiceband', 'choicescarf', 'choicespecs', 'assaultvest']);
    const IMPLEMENTED_ABILITIES = new Set([]);

    const extend = (key, props) => { HAND[key] = Object.assign({}, HAND[key], props); };
    ['hyperspacehole', 'hyperspacefury'].forEach((k) => extend(k, { bypassProtect: true, bypassSub: true }));
    extend('thousandarrows', { ignoreImmunity: true });
    ['sunsteelstrike', 'moongeiststrike', 'lightthatburnsthesky', 'menacingmoonrazemaelstrom', 'searingsunrazesmash'].forEach((k) => extend(k, { ignoreAbility: true }));
    extend('snipeshot', { noRedirect: true });
    ['falseswipe', 'holdback'].forEach((k) => extend(k, { leaveOne: true }));

    return { HAND, BYPASS_PROTECT, ABILITY_HOOKS, ITEM_HOOKS, IMPLEMENTED_ITEMS, IMPLEMENTED_ABILITIES };
});
