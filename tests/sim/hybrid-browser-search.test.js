'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const H = require('./helpers.js');
const W = require('../../js/sim/ai/hybrid/searchWorker.js');

test('browser hybrid builds and searches a Mega battle with residuals and hazards', async () => {
  const dir = path.resolve(__dirname, '../../js/sim/ai/hybrid');
  globalThis.Sim = { HeuristicAI: H.loadSim().HeuristicAI };
  require('../../js/sim/ai/hybrid/beliefTracker.js');
  globalThis.document = { currentScript: { src: pathToFileURL(path.join(dir, 'hybrid.js')).href } };
  globalThis.fetch = async (url) => ({ json: async () => {
    try { return JSON.parse(fs.readFileSync(url, 'utf8')); } catch (_) { return {}; }
  } });
  let searched = false, payload;
  globalThis.Worker = class {
    postMessage(d) { searched = true; payload = d; const result = W.run({ ...d, nodes: 4 }); queueMicrotask(() => this.onmessage({ data: { id: d.id, result } })); }
  };
  require('../../js/sim/ai/hybrid/hybrid.js');
  await new Promise(setImmediate);
  const bt = H.battle([H.slot('Metagross', { item: 'Metagrossite' }), H.slot('Snorlax'), H.slot('Blastoise')],
    [H.slot('Gyarados'), H.slot('Gengar'), H.slot('Charizard')], { rules: { bring: 3 } });
  bt.field.weather = 'sand'; bt.field.weatherTurns = 3; bt.sides[0].cond.stealthRock = true;
  const choice = await globalThis.Sim.HybridAI.choose(bt, 0, () => 0);
  assert.ok(searched);
  assert.equal(globalThis.Sim.HybridAI.stats.searched, 1);
  assert.equal(bt.choose(0, choice).ok, true);
  const illusion = H.battle([H.slot('Zoroark', { ability: 'Illusion', moves: ['Night Daze', 'Protect'] }), H.slot('Snorlax'), H.slot('Incineroar')],
    [H.slot('Zoroark', { ability: 'Illusion', moves: ['Night Daze', 'Protect'] }), H.slot('Gengar'), H.slot('Charizard')], { rules: { bring: 3 } });
  const illusionChoice = await globalThis.Sim.HybridAI.choose(illusion, 0, () => 0);
  assert.notEqual(payload.state.on[1][0], null, 'disguised opponents occupy their search slot');
  assert.equal(payload.state.disguised[0][0], true);
  assert.equal(illusion.choose(0, illusionChoice).ok, true);
});
