/** Original rank emblems drawn as SVG (no game artwork). window.PCGEmblems.svg(rankIndex, size) -> SVGElement. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./config.js'));
    else root.PCGEmblems = factory(root.PCGRankedConfig);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (cfg) {
    'use strict';
    const SHAPES = [
        '<circle cx="32" cy="32" r="22"/><path d="M32 18v28M18 32h28" class="ink"/>',                                   // Youngster
        '<path d="M32 6 54 19v26L32 58 10 45V19Z"/><path d="m20 36 12-12 12 12" class="ink"/>',                          // Ace Trainer
        '<path d="M32 6 56 14v18c0 14-10 22-24 27C18 54 8 46 8 32V14Z"/><path d="m20 28 12 10 12-10M20 40l12 9 12-9" class="ink"/>', // Veteran
        '<path d="M32 4 40 22l20 2-15 13 5 20-18-11-18 11 5-20L4 24l20-2Z"/>',                                           // Gym Leader
        '<path d="M32 3 57 32 32 61 7 32Z"/><path d="M32 15 46 32 32 49 18 32Z" class="ink"/>',                          // Frontier Brain
        '<path d="M10 10h44v24c0 13-10 22-22 26C20 56 10 47 10 34Z"/><path d="M20 20h8v18h-8zM36 20h8v18h-8zM28 28h8v18h-8z" class="ink"/>', // Elite Four
        '<path d="m6 18 14 12 12-22 12 22 14-12-6 32H12Z"/><path d="M14 54h36v6H14Z"/>',                                 // Champion
        '<path d="M32 2 39 18 56 8 50 27 63 34 47 40 52 60 32 47 12 60 17 40 1 34 14 27 8 8 25 18Z"/><circle cx="32" cy="32" r="9" class="ink"/>' // Legend
    ];
    function markup(i, size, label) {
        const unranked = !(i >= 0);
        const r = unranked ? { id: 'unranked', name: 'Unranked', color: '#8b93a3' } : cfg.ranks[i];
        return '<svg class="rk-emblem rk-' + r.id + '" viewBox="0 0 64 64" width="' + (size || 64) + '" height="' + (size || 64) + '" role="img" aria-label="' + (label || r.name) + '" style="--rk:' + r.color + '">' +
            (unranked ? '<circle cx="32" cy="32" r="24"/><path d="M25 25a7 7 0 1 1 9 7c-2 1-2 3-2 5M32 44v2" class="ink"/>' : SHAPES[i]) + '</svg>';
    }
    function svg(i, size, label) { const d = document.createElement('div'); d.innerHTML = markup(i, size, label); return d.firstChild; }
    return { markup, svg };
});
