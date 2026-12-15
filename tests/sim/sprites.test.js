'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const MS = require('../../js/mega-sprites.js');

test('back sprites: ani-back first, then the existing front chain as fallback', () => {
    const c = MS.spriteChain('Venusaur', { back: true });
    assert.equal(c[0], 'https://play.pokemonshowdown.com/sprites/ani-back/venusaur.gif');
    assert.ok(c.includes('https://play.pokemonshowdown.com/sprites/ani/venusaur.gif'), 'front sprite stays as fallback');
    assert.equal(MS.spriteUrl('Venusaur'), 'https://play.pokemonshowdown.com/sprites/ani/venusaur.gif', 'front URL unchanged');
});
test('back sprites for a mega form never fall back to the base species BACK sprite before the exact front form', () => {
    const c = MS.spriteChain('Salamence-Mega', { back: true });
    assert.equal(c[0], 'https://play.pokemonshowdown.com/sprites/ani-back/salamence-mega.gif');
    assert.ok(!c.slice(0, c.indexOf('https://play.pokemonshowdown.com/sprites/ani/salamence-mega.gif')).some((u) => /ani-back\/salamence\.gif/.test(u)));
});
