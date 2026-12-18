'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const sprites = require('../../js/sim/ui/berry-sprites.js');

test('eating a berry emits one sprite event before its effect', () => {
  const bt = H.battle([
    H.slot('Snorlax', { item: 'Sitrus Berry' }), H.slot('Blastoise'), ...H.filler()
  ], [H.slot('Garchomp'), H.slot('Venusaur'), ...H.filler()]);
  const mon = bt.sides[0].active[0];
  mon.hp = Math.floor(mon.maxHp * 0.4);
  const start = bt.log.length;
  bt._itemUpdate(mon);
  const events = bt.log.slice(start);
  const bites = events.filter((e) => e.berry);
  assert.equal(bites.length, 1);
  assert.equal(bites[0].mon, mon.uid);
  assert.equal(bites[0].berry, 'Sitrus Berry');
  assert.ok(events.indexOf(bites[0]) < events.findIndex((e) => e.kind === 'heal'));
  assert.ok(sprites.sitrusberry.startsWith('data:image/png;base64,'));
  assert.ok(sprites.oranberry);
});

test('forced eating identifies the eater without consuming their held item', () => {
  const bt = H.battle([
    H.slot('Snorlax', { item: 'Leftovers' }), H.slot('Blastoise'), ...H.filler()
  ], [H.slot('Garchomp'), H.slot('Venusaur'), ...H.filler()]);
  const mon = bt.sides[0].active[0], start = bt.log.length;
  bt.eatBerryNow(mon, 'Oran Berry');
  const bites = bt.log.slice(start).filter((e) => e.berry);
  assert.equal(bites.length, 1);
  assert.equal(bites[0].mon, mon.uid);
  assert.equal(bites[0].berry, 'Oran Berry');
  assert.equal(mon.itemConsumed, false);
  const n = bt.log.length;
  bt.consumeItem(mon, 'used');
  assert.equal(bt.log.slice(n).filter((e) => e.berry).length, 0);
});

test('berry animation uses the matching sprite, bites and removes its layer', async () => {
  const animations = [], nodes = [];
  const node = () => ({
    style: { cssText: '' }, children: [], setAttribute() {},
    appendChild(n) { this.children.push(n); }, remove() { this.removed = true; },
    animate(frames, opts) { animations.push({ frames, opts }); return {}; }
  });
  const oldDoc = global.document, oldSprites = global.BerrySprites, oldFx = global.MoveFX;
  try {
    global.document = { createElement() { const n = node(); nodes.push(n); return n; } };
    global.BerrySprites = sprites;
    require('../../js/sim/ui/movefx.js');
    const rect = { left: 0, top: 0, width: 640, height: 400 };
    const scene = node(); scene.getBoundingClientRect = () => rect;
    const body = node(); body.getBoundingClientRect = () => ({ left: 100, top: 100, width: 80, height: 80 });
    const mon = { querySelector: () => body, classList: { contains: () => true } };
    await global.MoveFX.berry({ scene, k: () => 0.001 }, mon, 'Sitrus Berry');
    assert.equal(nodes[1].src, sprites.sitrusberry);
    assert.ok(animations.some((a) => a.frames.some((f) => f.clipPath && f.clipPath.startsWith('polygon'))));
    assert.ok(scene.children[0].removed);
  } finally {
    global.document = oldDoc; global.BerrySprites = oldSprites; global.MoveFX = oldFx;
  }
});
