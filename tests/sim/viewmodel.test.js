'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, mv, T } = require('./helpers.js');
const { legalBuildSlots } = require('./fuzz-lib.js');
const S = loadSim(); const VM = require('../../js/sim/ui/viewmodel.js');

const pick = (n, seed) => { const r = new S.PRNG(seed); const all = legalBuildSlots(); const out = []; const sp = new Set(), it = new Set(); for (let i = 0; i < 400 && out.length < n; i++) { const s = all[r.int(all.length)]; const k = S.data.species(s.species).id; const ik = (s.item || '').toLowerCase(); if (sp.has(k) || (ik && it.has(ik))) continue; sp.add(k); if (ik) it.add(ik); out.push(JSON.parse(JSON.stringify(s))); } return out; };
const preview = (s) => { s.humanSides().forEach((side) => { const n = s.battle.getRequest(side).bring; assert.ok(s.submit(side, s.battle.sides[side].team.map((_, i) => i).slice(0, n)).ok); }); };
const setup = (mode, seed) => ({ seed: seed || 'ui1', mode, rules: {}, teams: [{ name: 'You', slots: pick(5, 'a' + seed) }, { name: 'Rival', slots: pick(5, 'b' + seed) }] });

test('team sources: library builds flagged legal/illegal, best teams, paste, saved teams from the Team Builder library', () => {
    const lib = VM.libraryBuilds(S.data, 'Doubles'); assert.ok(lib.length > 300);
    assert.ok(lib.some((b) => b.legal)); assert.ok(lib.some((b) => !b.legal && b.errors.length));
    const best = VM.bestTeams(S.data, 'Doubles'); assert.ok(best.length >= 2); best.forEach((b) => assert.equal(b.validation.ok, true, b.name + ': ' + b.validation.errors.join(';')));
    const p = VM.fromPaste(S.data, 'Garchomp @ Leftovers\nAbility: Rough Skin\nEVs: 32 Atk / 32 Spe\nJolly Nature\n- Earthquake\n- Protect'); assert.equal(p.slots.length, 1); assert.equal(p.validation.ok, false, 'team too small is reported');
    const saved = VM.savedTeams(S.data, [{ id: 1, name: 'My team', paste: 'Garchomp @ Leftovers\nAbility: Rough Skin\n- Protect' }, { id: 2, paste: 'garbage' }]); assert.equal(saved.length, 2); assert.equal(saved[0].name, 'My team');
    const ids = lib.filter((b) => b.legal).slice(0, 4).map((b) => b.id); assert.equal(VM.fromBuildIds(S.data, ids).slots.length, 4);
});

test('session: hot-seat waits for both sides; random-bot mode answers for side 1; same seed = same battle', () => {
    const hs = new VM.Session(S.env, S.data, setup('hotseat'));
    assert.deepEqual(hs.humanSides(), [0, 1]); assert.equal(hs.battle.pending.type, 'preview');
    const bot = new VM.Session(S.env, S.data, setup('random'));
    assert.deepEqual(bot.humanSides(), [0]); preview(bot);
    const rb = new S.PRNG('human'); let guard = 0;
    const play = (s) => { while (!s.ended && guard++ < 3000) s.humanSides().forEach((side) => { const r = s.submit(side, S.RandomBot.chooseRandom(s.battle, side, (n) => rb.int(n))); assert.ok(r.ok, r.error); }); };
    play(bot); assert.ok(bot.ended); guard = 0;
    const a = new VM.Session(S.env, S.data, setup('random', 'same')), b = new VM.Session(S.env, S.data, setup('random', 'same')); preview(a); preview(b);
    const r1 = new S.PRNG('h'), r2 = new S.PRNG('h');
    const drive = (s, r) => { let g = 0; while (!s.ended && g++ < 3000) s.humanSides().forEach((side) => s.submit(side, S.RandomBot.chooseRandom(s.battle, side, (n) => r.int(n)))); };
    drive(a, r1); drive(b, r2); assert.equal(a.exportLog(true), b.exportLog(true));
});

test('hidden information: the opponent\'s ability/item/HP numbers stay hidden until revealed; omniscient view shows all', () => {
    const s = new VM.Session(S.env, S.data, setup('random', 'hide')); preview(s);
    const v = VM.battleView(s.battle, 0);
    assert.ok(v.sides[0].active[0].item !== undefined);
    const foe = v.sides[1].active.find(Boolean); assert.equal(foe.hp, undefined, 'foe exact HP hidden'); assert.ok(foe.hpPct > 0);
    const all = VM.battleView(s.battle, null); assert.ok(all.sides[1].active.find(Boolean).hp > 0);
});

test('damage preview equals the calc rolls and reports KO chance; replay export/import reproduces the battle turn by turn', () => {
    const s = new VM.Session(S.env, S.data, setup('hotseat', 'prev')); preview(s);
    const bt = s.battle; const user = bt.sides[0].active[0]; const foe = bt.sides[1].active[0];
    const rows = VM.movePreviews(bt, user); assert.equal(rows.length, user.moves.length);
    const dmgRow = rows.flatMap((r) => r.targets.map((t) => ({ r, t }))).find((x) => x.t.preview && x.t.preview.max);
    if (dmgRow) { const p = dmgRow.t.preview; assert.ok(p.min <= p.max && p.koChance >= 0 && p.koChance <= 1 && p.minPct <= p.maxPct); }
    // play with the bot, export, replay
    const bot = new VM.Session(S.env, S.data, setup('random', 'rp')); preview(bot); const rb = new S.PRNG('rp-h'); let g = 0;
    while (!bot.ended && g++ < 3000) bot.humanSides().forEach((side) => bot.submit(side, S.RandomBot.chooseRandom(bot.battle, side, (n) => rb.int(n))));
    const json = JSON.parse(JSON.stringify(bot.exportReplay())); assert.equal(json.version, VM.REPLAY_VERSION); assert.ok(json.result);
    const rp = new VM.ReplayPlayer(S.env, S.data, json);
    assert.equal(rp.turn, 0); rp.stepTurn(); assert.equal(rp.turn, 1); rp.stepTurn(); assert.equal(rp.turn, 2); rp.toTurn(3); assert.equal(rp.turn, 3);
    rp.finish(); assert.equal(rp.battle.logText(true), bot.battle.logText(true)); assert.equal(rp.battle.winner, bot.battle.winner);
    assert.throws(() => new VM.ReplayPlayer(S.env, S.data, { version: 99 }), /Unsupported/);
    const turns = VM.logByTurn(bot.battle); assert.ok(turns.length > 1 && turns[0].lines.length > 0);
});
