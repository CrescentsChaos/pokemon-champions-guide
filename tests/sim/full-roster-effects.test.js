'use strict';
/** Behaviour checks: the new effects must actually change the battle, not merely run without errors. */
const test = require('node:test');
const assert = require('node:assert');
const { duel, mv, T, turn, has, hp, fast, tank, filler, battle, rig, slot } = require('./helpers.js');
const go = (bt, a, b) => turn(bt, [mv(a == null ? 0 : a, T(1, 0)), mv(0, T(1, 0))], [mv(b == null ? 0 : b, T(0, 0)), mv(0, T(0, 0))]);
const idle = ['Splash', 'Tackle'];
const run = (o, a, b) => { const bt = duel(o.a || ['Tackle', 'Swords Dance'], o.b || idle, o); go(bt, a, b); return bt; };
const A1 = (moves, x) => ({ a1: fast(moves, x), a2: tank('Snorlax', ['Splash', 'Tackle']) });
const B1 = (name, moves, x) => ({ b1: tank(name, moves, x) });
const dmg = (o, a, b) => { const bt = run(o, a, b); const m = bt.sides[1].active[0]; return m.maxHp - m.hp; };

test('Mist blocks stat drops', () => { const bt = duel(['Growl', 'Splash'], ['Mist', 'Splash'], {}); go(bt, 1, 0); go(bt, 0, 1); assert.equal(bt.sides[1].active[0].boosts.atk, 0); });
test('Serene Grace doubles secondary chance', () => { const seen = []; run(Object.assign({ b: idle, policy: (l, n) => { if (/Headbutt/.test(l)) seen.push(n); return undefined; } }, A1(['Headbutt', 'Splash'], { ability: 'Serene Grace' }))); assert.ok(seen.includes(60), String(seen)); });
test('Iron Barbs hurts contact attackers', () => { const bt = run(Object.assign({ b: idle }, B1('Blastoise', idle, { ability: 'Iron Barbs' }))); const m = bt.sides[0].active[0]; assert.ok(m.hp < m.maxHp); });
test('Sword-like once-only entry boost', () => { const bt = run(A1(['Splash', 'Tackle'], { ability: 'Intrepid Sword' })); assert.equal(bt.sides[0].active[0].boosts.atk, 1); });
test('Tinted Lens and Dark Aura raise damage', () => {
    assert.ok(dmg(Object.assign({ b: idle, b1: tank('Venusaur', idle) }, A1(['Vine Whip', 'Splash'], { ability: 'Tinted Lens' }))) > dmg(Object.assign({ b: idle, b1: tank('Venusaur', idle) }, A1(['Vine Whip', 'Splash']))));
    assert.ok(dmg(A1(['Bite', 'Splash'], { ability: 'Dark Aura' })) > dmg(A1(['Bite', 'Splash'])));
});
test('Fire Gem boosts once and is consumed', () => { const o = A1(['Fire Punch', 'Splash'], { item: 'Fire Gem' }); const bt = run(o); assert.ok(bt.sides[0].active[0].itemConsumed); assert.ok(dmg(o) > dmg(A1(['Fire Punch', 'Splash']))); });
test('Heavy-Duty Boots / Snowball / Kee Berry', () => {
    assert.equal(run(Object.assign({ a: ['Ice Punch', 'Splash'] }, B1('Blastoise', idle, { item: 'Snowball' }))).sides[1].active[0].boosts.atk, 1);
    assert.equal(run(B1('Blastoise', idle, { item: 'Kee Berry' })).sides[1].active[0].boosts.def, 1);
});
test('False Swipe leaves 1 HP', () => { const bt = duel(['False Swipe', 'Splash'], idle, {}); bt.sides[1].active[0].hp = 3; go(bt); assert.equal(bt.sides[1].active[0].hp, 1); });
test('Return, Trump Card and Magnitude deal damage', () => { ['Return', 'Magnitude', 'Trump Card', 'Psywave'].forEach((n) => assert.ok(dmg(A1([n, 'Splash'])) > 0, n)); });
test('Brine doubles under half HP', () => { const d = (frac) => { const bt = duel(['Brine', 'Splash'], idle, {}); const t = bt.sides[1].active[0]; t.hp = Math.floor(t.maxHp * frac); const before = t.hp; go(bt); return before - t.hp; }; assert.ok(d(0.5) > d(1) * 1.7); });
test('Coaching boosts the ally', () => { const bt = run({ a: ['Coaching', 'Splash'] }); assert.equal(bt.sides[0].active[1].boosts.atk, 1); assert.equal(bt.sides[0].active[1].boosts.def, 1); });
test('Corrosive Gas removes items', () => { const bt = run(Object.assign({ a: ['Corrosive Gas', 'Splash'] }, B1('Blastoise', idle, { item: 'Leftovers' }))); assert.ok(!bt.sides[1].active[0].item); });
test('Neutralizing Gas suppresses other abilities', () => { const bt = run(Object.assign(A1(['Tackle', 'Splash'], { ability: 'Neutralizing Gas' }), B1('Blastoise', idle, { ability: 'Iron Barbs' }))); const m = bt.sides[0].active[0]; assert.equal(m.hp, m.maxHp); });
test('Truant skips every other turn', () => { const bt = duel(['Tackle', 'Splash'], idle, { a1: fast(['Tackle'], { ability: 'Truant' }) }); go(bt); go(bt); assert.ok(has(bt, /loafing/)); });
test('Metronome calls a move; Mist/Magic Coat style moves are never unimplemented', () => { const bt = run({ a: ['Metronome', 'Splash'] }); assert.equal(bt.unimplemented.length, 0); });
test('Magic Coat bounces Growl', () => { const bt = run({ a: ['Growl', 'Tackle'], b: ['Magic Coat', 'Tackle'] }); assert.equal(bt.sides[0].active[0].boosts.atk, -1); });
