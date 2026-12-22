/**
 * Replay review: turns a stored replay into turn-by-turn data for the review screen. Pure logic, UMD (window.PCGReview).
 *   PCGReview.analyze(ViewModel, env, data, replay, side)
 * The battle is re-played with the real engine from its seed and recorded choices, so every number shown (HP, damage, rolls, switches, abilities, items, field)
 * is what actually happened. Damage calculations come from the engine's own calculator (Battle.hitCalcs): the allowed range and the roll that was drawn.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PCGReview = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const sideOf = (uid) => (uid ? Number(String(uid).charAt(0)) : -1);
    const name = (m) => (m && ((m.baseRec && m.baseRec.Name) || m.name)) || '?';
    const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
    const sym = (v) => (v < 0 ? -1 : 1) * Math.round(Math.abs(v) * 10) / 10;
    const FAIL = /doesn't affect|protected itself|but it failed|it failed|missed|avoided the attack|had no effect/i;

    function describeTeams(b, replay) {
        return [0, 1].map((s) => b.sides[s].team.map((m, j) => {
            const sl = (replay.teams[s] && replay.teams[s].slots && replay.teams[s].slots[j]) || {};
            return { idx: j, uid: m.uid, species: name(m), nickname: sl.nickname || '', level: m.level, nature: sl.nature || m.nature || '', ability: sl.ability || m.baseAbility || m.ability || '', item: sl.item != null ? sl.item : (m.item || ''),
                moves: (sl.moves && sl.moves.length ? sl.moves : m.moves.map((x) => x.name)).filter(Boolean), evs: sl.evs || m.evs || {}, types: (m.types || []).slice(), maxHp: m.maxHp, brought: b.sides[s].bring.indexOf(m) >= 0, lead: false, tera: sl.tera || '' };
        }));
    }
    function snapshot(b) {
        const side = (s) => b.sides[s].team.map((m) => ({ uid: m.uid, species: name(m), hp: m.hp, max: m.maxHp, pct: pct(m.hp, m.maxHp), fainted: !!m.fainted, status: m.status || '', active: b.sides[s].active.indexOf(m) >= 0, brought: b.sides[s].bring.indexOf(m) >= 0, mega: !!m.mega, tera: !!m.terastallized, boosts: Object.keys(m.boosts || {}).filter((k) => m.boosts[k]).map((k) => k + (m.boosts[k] > 0 ? '+' : '') + m.boosts[k]) }));
        const f = b.field || {}; const chips = [];
        if (f.weather) chips.push('Weather: ' + f.weather); if (f.terrain) chips.push('Terrain: ' + f.terrain); if (f.trickRoom) chips.push('Trick Room'); if (f.gravity) chips.push('Gravity'); if (f.wonderRoom) chips.push('Wonder Room'); if (f.magicRoom) chips.push('Magic Room');
        const sideChips = [0, 1].map((s) => { const c = b.sides[s].cond || {}; return Object.keys(c).filter((k) => c[k] && (!Array.isArray(c[k]) || c[k].length)).map((k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase())); });
        return { sides: [side(0), side(1)], field: chips, sideConds: sideChips };
    }
    function decode(b, side, choice, extra) {
        const out = [];
        if (Array.isArray(choice) && choice.length && typeof choice[0] === 'number') { // team preview: picks, first ones lead
            const t = b.sides[side].team; out.push({ side, kind: 'preview', text: 'Brings ' + choice.map((i) => name(t[i])).join(', ') + '. Leads: ' + choice.slice(0, 2).map((i) => name(t[i])).join(' and ') + '.', bring: choice.slice(), leads: choice.slice(0, 2) });
            return out;
        }
        (Array.isArray(choice) ? choice : [choice]).forEach((d, slot) => {
            if (!d || !d.kind) return; const mon = b.sides[side].active[slot];
            if (d.kind === 'move') {
                const mv = mon && mon.moves[d.moveIndex]; const tg = d.target && b.sides[d.target.side] ? b.sides[d.target.side].active[d.target.slot] : null;
                out.push({ side, slot, kind: 'move', mon: name(mon), move: mv ? mv.name : '?', target: tg ? name(tg) : '', targetSide: d.target ? d.target.side : null, tera: !!d.tera, mega: !!d.mega, text: name(mon) + ' uses ' + (mv ? mv.name : '?') + (tg ? ' on ' + name(tg) : '') + (d.tera ? ' (Terastallizing)' : '') + (d.mega ? ' (Mega Evolving)' : '') });
            } else if (d.kind === 'switch') {
                const to = b.sides[side].team[d.teamIdx]; out.push({ side, slot, kind: 'switch', mon: name(mon), to: name(to), text: (mon ? name(mon) + ' switches to ' : 'Sends in ') + name(to) });
            }
        });
        return out;
    }

    function analyze(VM, env, data, replay, mySide) {
        const rp = new VM.ReplayPlayer(env, data, replay); const b0 = rp.battle; const teams = describeTeams(b0, replay);
        const frames = []; let calcFrom = 0; mySide = mySide === 1 ? 1 : 0;
        let prev = snapshot(b0);
        while (!rp.atEnd) {
            const startTurn = rp.battle.turn, logFrom = rp.battle.log.length, decisions = []; const calcStart = rp.battle.hitCalcs.length; let guard = 0;
            while (!rp.atEnd && guard++ < 400 && !(rp.battle.turn > startTurn && rp.battle.pending && rp.battle.pending.type === 'move' && rp._allBefore())) {
                const c = rp.replay.choices[rp.cursor]; try { decode(rp.battle, c.side, c.choice).forEach((d) => decisions.push(d)); } catch (e) { /* undecodable choice: the log still tells the story */ }
                rp._feed();
            }
            const b = rp.battle; const snap = snapshot(b);
            const events = b.log.slice(logFrom).filter((e) => e.kind !== 'rng').map((e) => ({ kind: e.kind, text: e.text, side: sideOf(e.mon), mon: e.mon || null, amount: e.amount, move: e.move, mult: e.mult, crit: e.crit, turn: e.turn }));
            const uidName = (u) => { const m = b.sides[sideOf(u)] && b.sides[sideOf(u)].team.find((x) => x.uid === u); return name(m); };
            const calcs = b.hitCalcs.slice(calcStart).map((c) => ({ attacker: uidName(c.user), attackerSide: sideOf(c.user), target: uidName(c.target), targetSide: sideOf(c.target), move: c.move, min: c.min, max: c.max, minPct: pct(c.min, c.maxHp), maxPct: pct(c.max, c.maxHp),
                amount: c.amount, dealt: c.dealt, pct: pct(c.dealt, c.maxHp), hpBefore: c.hp, maxHp: c.maxHp, roll: c.roll, of: c.of, crit: c.crit, mult: c.mult, ko: c.hp - c.dealt <= 0, hitSub: c.hitSub }));
            const loss = [0, 1].map((s) => snap.sides[s].reduce((n, m, j) => n + (m.brought ? Math.max(0, prev.sides[s][j].pct - m.pct) : 0), 0) / 4);
            const kos = [0, 1].map((s) => snap.sides[s].filter((m, j) => m.fainted && !prev.sides[s][j].fainted).length);
            const keys = []; if (kos[mySide]) keys.push('ko-me'); if (kos[1 - mySide]) keys.push('ko-opp'); if (decisions.some((d) => d.kind === 'switch')) keys.push('switch'); if (decisions.some((d) => d.tera)) keys.push('tera'); if (decisions.some((d) => d.mega)) keys.push('mega');
            const fails = []; let lastMove = null; events.forEach((e) => { if (e.kind === 'move') lastMove = e; else if (lastMove && (e.kind === 'fail' || FAIL.test(e.text))) { fails.push({ side: lastMove.side, text: lastMove.text + ' ' + e.text }); lastMove = null; } });
            if (fails.some((f) => f.side === mySide)) keys.push('fail');
            frames.push({ i: frames.length, turn: frames.length === 0 ? 0 : startTurn, label: frames.length === 0 ? 'Team preview and leads' : 'Turn ' + startTurn, events, decisions, calcs, hp: snap, prev, loss: loss.map((x) => Math.round(x * 10) / 10), kos, keys, fails, swing: sym(loss[1 - mySide] - loss[mySide]) });
            prev = snap;
        }
        // brought / lead flags from what actually happened
        frames[0] && frames[0].decisions.filter((d) => d.kind === 'preview').forEach((d) => { d.bring.forEach((i) => { teams[d.side][i].brought = true; }); d.leads.forEach((i) => { teams[d.side][i].lead = true; }); });
        const b = rp.battle; const result = b.winner === 'tie' ? 'draw' : b.winner === mySide ? 'win' : b.winner === 1 - mySide ? 'loss' : 'unfinished';
        return { side: mySide, names: [b.sides[0].name, b.sides[1].name], teams, frames, moments: moments(frames, mySide, result), result, turns: b.turn, hitCalcs: b.hitCalcs.length, ended: !!b.ended };
    }

    /** The turns that mattered, each backed by numbers from that turn. */
    function moments(frames, me, result) {
        const out = []; const add = (f, kind, title, detail) => out.push({ frame: f.i, turn: f.turn, kind, title, detail });
        const firstKo = (s) => frames.find((f) => f.kos[s]);
        const a = firstKo(1 - me); if (a) add(a, 'ko', 'First knockout is yours', 'Turn ' + a.turn + ': you took out the first Pokémon.');
        const o = firstKo(me); if (o) add(o, 'ko', 'First knockout is theirs', 'Turn ' + o.turn + ': your first Pokémon fell.');
        frames.filter((f) => f.i > 0).slice().sort((x, y) => Math.abs(y.swing) - Math.abs(x.swing)).slice(0, 3).filter((f) => Math.abs(f.swing) >= 15).forEach((f) => {
            add(f, 'swing', f.swing > 0 ? 'Big turn for you' : 'Big turn for them', 'Turn ' + f.turn + ': ' + (f.swing > 0 ? 'you came out ahead by ' : 'they came out ahead by ') + Math.abs(f.swing) + '% of a team\u2019s HP (you lost ' + f.loss[me] + '%, they lost ' + f.loss[1 - me] + '%).');
        });
        frames.forEach((f) => {
            f.decisions.filter((d) => d.kind === 'switch' && d.side === me).forEach((d) => {
                const m = f.hp.sides[me].find((x) => x.species === d.to && x.active); const before = f.prev.sides[me].find((x) => x.species === d.to);
                if (m && before && before.pct - m.pct >= 50) add(f, 'switch', 'Switch punished', 'Turn ' + f.turn + ': ' + d.to + ' came in and lost ' + Math.round(before.pct - m.pct) + '% of its HP the same turn.');
            });
            f.fails.filter((x) => x.side === me).forEach((x) => add(f, 'fail', 'Wasted action', 'Turn ' + f.turn + ': ' + x.text));
            if (f.keys.indexOf('tera') >= 0 || f.keys.indexOf('mega') >= 0) add(f, 'gimmick', f.keys.indexOf('tera') >= 0 ? 'Terastallization' : 'Mega Evolution', 'Turn ' + f.turn + ': ' + f.decisions.filter((d) => d.tera || d.mega).map((d) => d.text).join('; ') + '.');
        });
        const last = frames[frames.length - 1]; if (last && last.i > 0) add(last, 'end', result === 'win' ? 'Winning turn' : result === 'loss' ? 'Deciding turn' : 'Final turn', 'Turn ' + last.turn + ' ended the battle.');
        return out.sort((x, y) => x.frame - y.frame);
    }
    return { analyze, describeTeams, snapshot };
});
