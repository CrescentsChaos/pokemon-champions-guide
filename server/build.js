'use strict';
/** Copies the shared engine, ranked code and game data next to the Cloud Function. Run before every deploy. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(__dirname, 'functions', 'app');
if (!fs.existsSync(path.join(root, 'assets', 'pokemon.json'))) throw new Error('assets/*.json not found: run this in the full project.');
fs.rmSync(out, { recursive: true, force: true });
['js/utils.js', 'js/damage-calc.js', 'js/battle', 'js/sim', 'js/ranked', 'server/ranked'].forEach((p) => fs.cpSync(path.join(root, p), path.join(out, p), { recursive: true, filter: (f) => !/weights.*\.json$/.test(f) }));
['pokemon', 'moves', 'abilities', 'items', 'builds', 'best_teams', 'top_pokemons'].forEach((n) => fs.cpSync(path.join(root, 'assets', n + '.json'), path.join(out, 'assets', n + '.json')));
console.log('built', out);
