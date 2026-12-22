'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { playBattle, data, S } = require('./helpers.js');
const VM = require('../../js/sim/ui/viewmodel.js');
const Review = require('../../js/profile/review.js');
const mkReplay = (battle, teams) => ({ version: 1, seed: battle.seed, rules: battle.rules, mode: 'online', teams, choices: battle.choiceHistory, result: battle.ended ? { winner: battle.winner, turns: battle.turn } : null });

test('review rebuilds the battle turn by turn from the stored replay', () => {
    for (let seed = 1; seed <= 12; seed++) {
        const { battle, teams } = playBattle(seed, seed % 7, (seed * 5 + 1) % 12); const replay = mkReplay(battle, teams);
        const r = Review.analyze(VM, S.env, data, replay, 0);
        assert.equal(r.turns, battle.turn); assert.equal(r.ended, true);
        assert.equal(r.result, battle.winner === 'tie' ? 'draw' : battle.winner === 0 ? 'win' : 'loss');
        assert.equal(r.frames.length, battle.turn + 1, 'one frame for preview + one per turn');
        assert.equal(r.frames[0].label, 'Team preview and leads'); assert.equal(r.frames[1].label, 'Turn 1');
        assert.equal(r.teams[0].filter((m) => m.brought).length, 4); assert.equal(r.teams[1].filter((m) => m.lead).length, 2); assert.equal(r.teams[0][0].moves.length > 0, true);
        // every hit the engine made shows up once, with its allowed range containing the damage that was drawn
        assert.equal(r.frames.reduce((n, f) => n + f.calcs.length, 0), battle.hitCalcs.length);
        r.frames.forEach((f) => f.calcs.forEach((c) => { assert.ok(c.min <= c.amount && c.amount <= c.max, c.move + ' ' + c.min + '-' + c.max + ' got ' + c.amount); assert.ok(c.roll >= 0 && c.roll < c.of); }));
        // the last snapshot equals the engine's final state
        const last = r.frames[r.frames.length - 1].hp; [0, 1].forEach((s) => battle.sides[s].team.forEach((m, j) => { assert.equal(last.sides[s][j].hp, m.hp); assert.equal(last.sides[s][j].fainted, !!m.fainted); }));
        // faint counts match
        assert.equal(r.frames.reduce((n, f) => n + f.kos[0], 0), battle.sides[0].bring.filter((m) => m.fainted).length);
        // decisions: both sides decided every turn that was played
        r.frames.slice(1).forEach((f) => assert.ok(f.decisions.some((d) => d.side === 0) && f.decisions.some((d) => d.side === 1), 'turn ' + f.turn));
        JSON.stringify(r);
        assert.ok(r.moments.every((m) => m.frame >= 0 && m.frame < r.frames.length));
        assert.ok(r.moments.some((m) => m.kind === 'end'));
    }
});
test('review of the same replay from the other seat flips the result and swing', () => {
    const { battle, teams } = playBattle(4, 2, 7); const replay = mkReplay(battle, teams);
    const a = Review.analyze(VM, S.env, data, replay, 0), b = Review.analyze(VM, S.env, data, replay, 1);
    if (battle.winner !== 'tie') assert.notEqual(a.result, b.result);
    a.frames.forEach((f, i) => assert.equal(f.swing + b.frames[i].swing, 0));
});
test('a replay that is out of sync is reported, not guessed', () => {
    const { battle, teams } = playBattle(2, 1, 3); const replay = mkReplay(battle, teams); replay.choices = replay.choices.slice(); replay.choices[5] = { side: 0, choice: [{ kind: 'move', moveIndex: 99, target: { side: 1, slot: 0 } }] };
    assert.throws(() => Review.analyze(VM, S.env, data, replay, 0), /out of sync/);
});
