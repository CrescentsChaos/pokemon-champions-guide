'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const dondozo = () => H.slot('Dondozo', { ability: 'Unaware', moves: ['Splash'] });
const tatsu = () => H.slot('Tatsugiri', { ability: 'Commander', moves: ['Splash'] });
const idle = () => H.slot('Snorlax', { moves: ['Splash'] });
const foes = () => [H.slot('Garchomp', { moves: ['Tackle', 'Earthquake'] }), idle(), ...H.filler()];
const forced = () => ({ kind: 'forced' });
const splash = () => H.mv(0);

test('Commander activates after all lead entry abilities and redirects targeted attacks', () => {
  const bt = H.rig(H.battle([dondozo(), tatsu(), ...H.filler()], [
    H.slot('Pelipper', { ability: 'Drizzle', moves: ['Tackle', 'Earthquake'] }), idle(), ...H.filler()
  ]));
  const d = bt.sides[0].active[0], t = bt.sides[0].active[1];
  assert.equal(t.volatiles.commanding, d.uid);
  const commander = bt.log.findIndex((e) => /went inside/.test(e.text));
  const rain = bt.log.findIndex((e) => /rain began|started to rain|rain fell/i.test(e.text));
  assert.ok(rain >= 0 && commander > rain);
  const hp = d.hp, tHp = t.hp;
  H.turn(bt, [splash(), forced()], [H.mv(0, H.T(0, 1)), splash()]);
  assert.ok(d.hp < hp);
  assert.equal(t.hp, tHp);
  assert.ok(bt.log.some((e) => e.kind === 'redirect' && /took the attack/.test(e.text)));
});

test('Commander activates when either partner switches in', () => {
  for (const first of ['dondozo', 'tatsu']) {
    const team = first === 'dondozo' ? [dondozo(), idle(), tatsu(), ...H.filler()] : [tatsu(), idle(), dondozo(), ...H.filler()];
    const bt = H.rig(H.battle(team, foes()));
    H.turn(bt, [splash(), H.sw(2)], [H.mv(0, H.T(0, 0)), splash()]);
    const mons = bt.sides[0].active;
    const t = mons.find((m) => m.baseRec.Name === 'Tatsugiri');
    const d = mons.find((m) => m.baseRec.Name === 'Dondozo');
    assert.equal(t.volatiles.commanding, d.uid);
    assert.equal(d.boosts.atk, 2);
  }
});

test('Order Up boosts the stat matching the active Commander Tatsugiri forme', () => {
  const expected = new Map([
    ['Tatsugiri', 'atk'],
    ['Tatsugiri-Droopy', 'def'],
    ['Tatsugiri-Stretchy', 'spe']
  ]);
  for (const [form, stat] of expected) {
    const bt = H.rig(H.battle([
      H.slot('Dondozo', { ability: 'Unaware', moves: ['Order Up'] }),
      H.slot(form, { ability: 'Commander', moves: ['Splash'] }),
      ...H.filler()
    ], foes()));
    const dondozo = bt.sides[0].active[0];
    H.turn(bt, [H.mv(0, H.T(1, 0)), forced()], [H.mv(0, H.T(0, 0)), splash()]);
    assert.equal(dondozo.boosts[stat], 3, `${form} raises ${stat}`);
    for (const other of ['atk', 'def', 'spa', 'spd', 'spe']) {
      if (other !== stat) assert.equal(dondozo.boosts[other], 2, `${form} leaves ${other} at Commander's +2`);
    }
  }
});

test('Order Up does not boost Dondozo when Tatsugiri is not commanding it', () => {
  const bt = H.rig(H.battle([
    H.slot('Dondozo', { ability: 'Unaware', moves: ['Order Up'] }),
    idle(),
    ...H.filler()
  ], foes()));
  const dondozo = bt.sides[0].active[0];
  H.turn(bt, [H.mv(0, H.T(1, 0)), splash()], [H.mv(0, H.T(0, 0)), splash()]);
  assert.deepEqual(dondozo.boosts, { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 });
});

test('spread attacks hit Dondozo once and never hit the commanding Tatsugiri', () => {
  const bt = H.rig(H.battle([dondozo(), tatsu(), ...H.filler()], foes()));
  const d = bt.sides[0].active[0], t = bt.sides[0].active[1], hp = d.hp, tHp = t.hp;
  H.turn(bt, [splash(), forced()], [H.mv(1), splash()]);
  assert.ok(d.hp < hp); assert.equal(t.hp, tHp);
});

test('Commander locks both partners until the link ends', () => {
  const bt = H.rig(H.battle([
    H.slot('Dondozo', { ability: 'Unaware', item: 'Shed Shell', moves: ['U-turn'] }),
    tatsu(), idle(), ...H.filler()
  ], foes()));
  const d = bt.sides[0].active[0], t = bt.sides[0].active[1];
  // Even the usual escape methods cannot break Commander.
  d.types = ['Ghost'];
  assert.equal(bt.getRequest(0).active[0].canSwitch, false);
  assert.equal(bt._isTrapped(t), true);
  assert.equal(bt.choose(0, [H.sw(2), forced()]).ok, false);
  bt._forceOut(d); bt._forceOut(t);
  assert.equal(bt.sides[0].active[0], d);
  assert.equal(bt.sides[0].active[1], t);
  bt.faint(d);
  assert.equal(t.volatiles.commanding, undefined);
  assert.equal(bt._isTrapped(t), false);
});

test('pivot moves cannot open a switch request for a commanded Dondozo', () => {
  const bt = H.rig(H.battle([
    H.slot('Dondozo', { ability: 'Unaware', moves: ['U-turn'] }), tatsu(), idle(), ...H.filler()
  ], [idle(), idle(), ...H.filler()]));
  H.turn(bt, [H.mv(0, H.T(1, 0)), forced()], [splash(), splash()]);
  assert.equal(bt.sides[0].active[0].baseRec.Name, 'Dondozo');
  assert.equal(bt.getRequest(0).type, 'move');
});

test('Terastallization is selectable when enabled and changes the active type', () => {
  const bt = H.rig(H.battle([
    H.slot('Dragonite', { tera: 'Steel', moves: ['Iron Head'] }), idle(), ...H.filler()
  ], [H.slot('Sylveon', { moves: ['Splash'] }), idle(), ...H.filler()], { rules: { tera: true, bring: 2 } }));
  assert.equal(bt.getRequest(0).active[0].canTera, true);
  H.turn(bt, [H.mv(0, H.T(1, 0), { tera: true }), splash()], [splash(), splash()]);
  const dragon = bt.sides[0].active[0];
  assert.equal(dragon.terastallized, true);
  assert.equal(bt.typesOf(dragon).join(','), 'Steel');
  assert.ok(bt.log.some((e) => e.kind === 'tera' && /Terastallized into the Steel type/.test(e.text)));

  const disabled = H.battle([
    H.slot('Dragonite', { tera: 'Steel', moves: ['Iron Head'] }), idle(), ...H.filler()
  ], [H.slot('Sylveon', { moves: ['Splash'] }), idle(), ...H.filler()], { rules: { tera: false, bring: 2 } });
  assert.equal(disabled.getRequest(0).active[0].canTera, false);
  assert.equal(disabled.choose(0, [H.mv(0, H.T(1, 0), { tera: true }), splash()]).ok, false);
});

test('sets without a Tera Type use their native type and the opponent can Terastallize', () => {
  const bt = H.battle([
    H.slot('Dragonite', { moves: ['Iron Head'] }), idle(), ...H.filler()
  ], [
    H.slot('Sylveon', { moves: ['Splash'] }), idle(), ...H.filler()
  ], { rules: { tera: true, bring: 2 } });
  assert.equal(bt.sides[1].team[0].teraType, 'Fairy');
  assert.equal(bt.getRequest(1).active[0].canTera, true);
  const choice = H.loadSim().RandomBot.chooseRandom(bt, 1, () => 0, { switchPct: 0 });
  assert.equal(choice[0].tera, true);
  H.turn(bt, [H.mv(0, H.T(1, 0)), splash()], choice);
  assert.equal(bt.sides[1].active[0].terastallized, true);

  const aiBattle = H.battle([
    H.slot('Sylveon', { moves: ['Moonblast'] }), idle(), ...H.filler()
  ], [
    H.slot('Dragonite', { tera: 'Steel', moves: ['Iron Head'] }), idle(), ...H.filler()
  ], { rules: { tera: true, bring: 2 } });
  const dragon = aiBattle.sides[1].active[0], sylveon = aiBattle.sides[0].active[0];
  dragon.hp = Math.round(dragon.maxHp * 0.5); dragon.stats.spe = 1;
  sylveon.hp = Math.round(sylveon.maxHp * 0.3);
  aiBattle.addLog('move', 'Sylveon used Moonblast!', { mon: sylveon.uid, move: 'Moonblast' });
  const aiChoice = H.loadSim().HeuristicAI.choose(aiBattle, 1, () => 0);
  assert.equal(aiChoice[0].tera, true, 'the opponent AI should use Tera to answer the known Fairy attack');
  H.turn(aiBattle, [H.mv(0, H.T(1, 0)), splash()], aiChoice);
  assert.equal(dragon.terastallized, true);
});

test('Tera can survive a Fairy attack and return a KO', () => {
  const bt = H.battle([
    H.slot('Dragonite', { tera: 'Steel', moves: ['Iron Head'] }), idle(), ...H.filler()
  ], [H.slot('Sylveon', { moves: ['Moonblast'] }), idle(), ...H.filler()], { rules: { tera: true, bring: 2 } });
  const dragon = bt.sides[0].active[0], sylveon = bt.sides[1].active[0];
  dragon.hp = Math.round(dragon.maxHp * 0.5); dragon.stats.spe = 1;
  sylveon.hp = Math.round(sylveon.maxHp * 0.3);
  bt.addLog('move', 'Sylveon used Moonblast!', { mon: sylveon.uid, move: 'Moonblast' });
  assert.equal(H.loadSim().HeuristicAI.choose(bt, 0, () => 0)[0].tera, true);
  dragon.hp = Math.round(dragon.maxHp * 0.3);
  assert.equal(H.loadSim().HeuristicAI.choose(bt, 0, () => 0)[0].tera, false, 'Tera cannot save it at this HP');
});

test('early offensive Tera is conserved for a stronger back sweeper', () => {
  const make = (bring) => {
    const bt = H.battle([
      H.slot('Blastoise', { tera: 'Water', moves: ['Surf'] }), idle(),
      H.slot('Kingambit', { tera: 'Dark', moves: ['Swords Dance', 'Kowtow Cleave'], nature: 'Adamant', evs: { atk: 32, hp: 32, spe: 2 } }),
      H.slot('Garchomp', { tera: 'Ground', moves: ['Swords Dance', 'Earthquake'] })
    ], [H.slot('Charizard', { moves: ['Splash'] }), idle(), ...H.filler()], { rules: { tera: true, bring } });
    const mon = bt.sides[0].active[0]; mon.hp = Math.round(mon.maxHp * 0.75);
    return bt;
  };
  const ai = H.loadSim().HeuristicAI;
  assert.equal(ai.choose(make(2), 0, () => 0)[0].tera, true);
  assert.equal(ai.choose(make(4), 0, () => 0)[0].tera, false);
});
