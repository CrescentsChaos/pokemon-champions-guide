'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

test('all catalogued local sprites resolve for front, back, shiny, and shiny back', () => {
    const variants = [
        [{}, ''],
        [{ shiny: true }, '-shiny'],
        [{ back: true }, '-back'],
        [{ shiny: true, back: true }, '-shiny-back']
    ];

    for (const species of MS.LOCAL_MISSING_SPRITES.keys()) {
        for (const [options, suffix] of variants) {
            const url = MS.getLocalMissingSpriteUrl(species, { ...options, prefix: '../' });
            const fileName = url.split('/').pop();
            assert.ok(fs.existsSync(path.join(__dirname, '..', '..', 'assets', 'missing-sprites', fileName)), `${fileName} exists`);
            assert.equal(MS.spriteUrl(species, { ...options, prefix: '../' }), url, `${species} ${suffix || 'front'}`);
            assert.equal(MS.spriteChain(species, { ...options, prefix: '../' })[0], url);
        }
    }

    for (const form of ['aqua', 'blaze', 'combat']) {
        const species = `Tauros-Paldea-${form}`;
        assert.equal(
            MS.spriteUrl(species, { prefix: '../' }),
            `../assets/missing-sprites/tauros-paldea-${form}.gif`
        );
    }
});

test('all missing-sprite assets map to local files without routing Mega forms through that folder', () => {
    for (const [species, stem] of MS.LOCAL_MISSING_SPRITES) {
        assert.ok(!/-mega(?:-[xyz])?$|-primal$/.test(species), `${species} is not a Mega form`);
        assert.equal(MS.getLocalMissingSpriteUrl(species, { prefix: '../' }), `../assets/missing-sprites/${stem}.gif`);
    }
    assert.equal(MS.getLocalMissingSpriteUrl('Charizard-Mega-X'), null);
    assert.equal(MS.getLocalMissingSpriteUrl('Kyogre-Primal'), null);
});

test('all Tatsugiri forms use the shared Mega sprite when holding Tatsugirinite', () => {
    const forms = ['Tatsugiri', 'Tatsugiri-Droopy', 'Tatsugiri-Stretchy'];
    const localFront = '../assets/mega-sprites/tatsugiri-mega.gif';
    const localBack = '../assets/mega-sprites-back/tatsugiri-mega.gif';

    for (const species of forms) {
        assert.equal(MS.resolveMegaSpriteUrl(species, 'Tatsugirinite', { prefix: '../' }), localFront);
        assert.equal(MS.spriteUrl(species, { item: 'Tatsugirinite', prefix: '../' }), localFront);
        assert.equal(MS.spriteUrl(species, { item: 'Tatsugirinite', back: true, prefix: '../' }), localBack);
        assert.equal(MS.megaBaseSpeciesName(species), 'Tatsugiri');
        assert.ok(MS.spriteChain(species, { item: 'Tatsugirinite', prefix: '../' }).includes(
            'https://play.pokemonshowdown.com/sprites/ani/tatsugiri-mega.gif'
        ));
    }

    assert.equal(MS.spriteUrl('Tatsugiri-Mega', { prefix: '../' }), localFront);
    assert.equal(MS.megaBaseSpeciesName('Tatsugiri-Mega'), 'Tatsugiri');
});

test('Pokemon form names are formatted for display without changing stored names', () => {
    const cases = {
        'Charizard-Mega-X': 'Mega Charizard X',
        'Tauros-Paldea-Blaze': 'Paldean Tauros (Blaze)',
        'Tauros-Paldea-Combat': 'Paldean Tauros (Combat)',
        'Ninetales-Alola': 'Alolan Ninetales',
        'Palafin-Hero': 'Hero Palafin',
        'Raichu-Mega-Y': 'Mega Raichu Y',
        'Rotom-Wash': 'Wash Rotom',
        'Deoxys-Attack': 'Attack Deoxys',
        'Urshifu-Rapid-Strike': 'Rapid Strike Urshifu',
        'Meowstic-M': 'Meowstic (Male)'
    };
    for (const [species, expected] of Object.entries(cases)) {
        assert.equal(MS.formatPokemonName(species), expected);
    }
    assert.equal(MS.formatPokemonName('Paldean Tauros (Blaze)'), 'Paldean Tauros (Blaze)');
});
