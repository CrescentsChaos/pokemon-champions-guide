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
    assert.ok(c[0].endsWith('assets/mega-sprites-back/salamence-mega.gif'), 'local back folder is tried first');
    assert.equal(c[1], 'https://play.pokemonshowdown.com/sprites/ani-back/salamence-mega.gif');
    assert.ok(!c.slice(0, c.indexOf('https://play.pokemonshowdown.com/sprites/ani/salamence-mega.gif')).some((u) => /ani-back\/salamence\.gif/.test(u)));
});

test('back chain tries assets/mega-sprites-back/ first for mega forms, then Showdown back, then the front chain', () => {
    const MS = require('../../js/mega-sprites.js');
    const c = MS.spriteChain('Garchomp-Mega-Z', { back: true, prefix: '../' });
    assert.equal(c[0], '../assets/mega-sprites-back/garchomp-mega-z.gif');
    assert.ok(c[1].includes('/sprites/ani-back/'));
    assert.ok(c.includes('../assets/mega-sprites/garchomp-mega-z.gif'), 'front chain stays as the last resort');
    const item = MS.spriteChain('Gyarados', { back: true, item: 'Gyaradosite', prefix: '../' });
    assert.equal(item[0], '../assets/mega-sprites-back/gyarados-mega.gif');
    assert.ok(!MS.spriteChain('Whimsicott', { back: true, prefix: '../' })[0].includes('mega-sprites-back'), 'non-megas never look in the mega back folder');
});
