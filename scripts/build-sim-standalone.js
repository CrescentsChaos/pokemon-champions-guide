'use strict';
/** Builds simulator/simulator-standalone.html: one self-contained file (CSS, scripts and JSON data inlined) that works when opened from disk. */
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..'); const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));
const scripts = ['js/mega-sprites.js', 'js/utils.js', 'js/battle/type-chart.js', 'js/battle/move-index.js', 'js/battle/ability-effects.js', 'js/battle/stat-modifiers.js', 'js/battle/move-power.js', 'js/battle/field-effects.js', 'js/battle/damage-core.js', 'js/battle/ko-chance.js', 'js/battle/pokemon-state.js', 'js/damage-calc.js',
    'js/sim/prng.js', 'js/sim/data.js', 'js/sim/paste.js', 'js/sim/team.js', 'js/sim/calc-bridge.js', 'js/sim/effects.js', 'js/sim/abilities.js', 'js/sim/items.js', 'js/sim/moves.js', 'js/sim/engine.js', 'js/sim/ai/random-bot.js', 'js/sim/ai/heuristic.js', 'js/sim/ai/coach.js', 'js/sim/props.js', 'js/sim/ui/fieldfx.js', 'js/sim/ui/viewmodel.js', 'js/sim/ui/berry-sprites.js', 'js/sim/ui/movefx-assets.js', 'js/sim/ui/movefx.js', 'js/sim/ui/app.js', 'js/sim/ui/boot.js'];
const names = ['pokemon', 'moves', 'abilities', 'items', 'builds', 'best_teams', 'top_pokemons'];
const data = {}; names.forEach((n) => { data[n] = JSON.parse(rd('assets/' + n + '.json')); });
const css = ['css/theme.css', 'css/style.css', 'css/simulator.css'].filter(exists).map(rd).join('\n');
const esc = (s) => s.replace(/<\/script/gi, '<\\/script');
const html = '<!DOCTYPE html>\n<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Battle Simulator (standalone preview)</title>\n<style>' + css + '\nbody{margin:0}.sim-wrap{padding-top:1rem}</style></head>\n<body class="sim-page"><main id="main-content" class="sim-wrap"><h1 class="sim-title">Battle Simulator <span class="sim-badge">Doubles</span></h1>\n<p class="sim-lead">Standalone preview: everything is inside this one file. Sprites load from the internet.</p>\n<div id="sim-root"><p id="sim-loading">Loading&hellip;</p></div><div id="sim-announce" class="sr-only" role="status" aria-live="polite"></div></main>\n<script>window.__SIM_DATA__ = ' + esc(JSON.stringify(data)) + ';window.isChampionsMode = true;</script>\n' + scripts.map((s) => '<script>\n' + esc(rd(s)) + '\n</script>').join('\n') + '\n</body></html>\n';
fs.writeFileSync(path.join(root, 'simulator', 'simulator-standalone.html'), html);
console.log('wrote simulator/simulator-standalone.html', Math.round(html.length / 1024) + ' KB');
