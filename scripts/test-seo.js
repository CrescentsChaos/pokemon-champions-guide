'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const seo = require('./build-seo.js');

// slug rule must match the browser copy in js/dex-shared.js
const sandbox = { window: {}, document: { addEventListener() {} }, location: { pathname: '/' } };
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'dex-shared.js'), 'utf8');
const m = src.match(/function pokemonSlug\(name\) \{[\s\S]*?\n    \}/);
assert(m, 'pokemonSlug not found in js/dex-shared.js');
const browserSlug = vm.runInNewContext('(' + m[0].replace('function pokemonSlug', 'function') + ')', sandbox);
['Mr. Mime', 'Nidoran\u2640', 'Flab\u00e9b\u00e9', "Farfetch'd", 'Charizard-Mega-X', 'Type: Null', 'Garchomp'].forEach((n) => {
    assert.strictEqual(seo.slugify(n), browserSlug(n), 'slug mismatch for ' + n);
});
assert.strictEqual(seo.slugify('Mr. Mime'), 'mr-mime');
assert.strictEqual(seo.slugify('Charizard-Mega-X'), 'charizard-mega-x');

// type matchups come from the site's own chart
const battle = seo.loadTypeChart();
const mu = seo.matchupsFor(battle, ['Dragon', 'Ground']);
assert(mu.quad.includes('Ice'), 'Garchomp takes 4x from Ice');
assert(mu.immune.includes('Electric'), 'Garchomp is immune to Electric');

// meta description stays within search-result length
const d = seo.metaDescription({ Name: 'Charizard-Mega-X', Type_1: 'Fire', Type_2: 'Dragon', Total_Stats: 634, Ability: ['Tough Claws', 'Blaze', 'Solar Power'] });
assert(d.length <= 160, 'description too long: ' + d.length);
console.log('SEO tests passed');
