'use strict';
const { loadSim } = require('./helpers.js');

function legalBuildSlots() {
    const S = loadSim();
    const list = [];
    S.data.builds.filter((b) => b.format === 'Doubles').forEach((b) => {
        const st = S.Team.buildStatus(S.data, b);
        if (st.legal) list.push(st.slot);
    });
    return list;
}

/** Random legal team: 4-6 library builds with distinct Pokedex numbers and items (species + item clause). */
function randomTeam(slots, rand, S) {
    const want = 4 + rand(3);
    const team = []; const species = new Set(), items = new Set();
    for (let tries = 0; tries < 200 && team.length < want; tries++) {
        const s = slots[rand(slots.length)];
        const sp = S.data.species(s.species);
        const sk = sp.id != null ? sp.id : sp.Name; const ik = s.item ? s.item.toLowerCase() : null;
        if (species.has(sk) || (ik && items.has(ik))) continue;
        species.add(sk); if (ik) items.add(ik);
        team.push(JSON.parse(JSON.stringify(s)));
    }
    return team;
}

/** Throws a string-tagged Error on any broken invariant. */
function checkInvariants(bt) {
    const seen = new Set();
    [0, 1].forEach((si) => {
        const side = bt.sides[si];
        side.active.forEach((m, slot) => {
            if (!m) return;
            if (m.fainted) throw new Error('fainted Pokemon in active slot: ' + m.name);
            if (m.slot !== slot) throw new Error('mon.slot mismatch for ' + m.name);
            if (seen.has(m.uid)) throw new Error('duplicate active ' + m.uid);
            seen.add(m.uid);
        });
        side.team.forEach((m) => {
            if (!(m.hp >= 0 && m.hp <= m.maxHp) || !Number.isInteger(m.hp)) throw new Error('bad HP on ' + m.name + ': ' + m.hp + '/' + m.maxHp);
            if (m.fainted !== (m.hp === 0)) throw new Error('fainted flag mismatch on ' + m.name + ' hp=' + m.hp);
            if (m.fainted && m.slot !== null) throw new Error('fainted mon still has a slot: ' + m.name);
            Object.keys(m.boosts).forEach((k) => { if (m.boosts[k] < -6 || m.boosts[k] > 6) throw new Error('boost out of range ' + k + ' on ' + m.name); });
            m.moves.forEach((mv) => { if (mv.pp < 0 || mv.pp > mv.maxPp) throw new Error('bad PP on ' + m.name + ' ' + mv.name); });
            if (m.slot !== null && side.active[m.slot] !== m) throw new Error('slot/active mismatch ' + m.name);
        });
        // a Mega that fainted reverts to base form, and Revival Blessing can bring it back: the log is the record that it happened
        if (side.megaUsed && !bt.log.some((e) => e.kind === 'mega' && String(e.mon).startsWith(si + ':'))) throw new Error('megaUsed without mega');
    });
}

function runOne(seed, slots, S, opts) {
    opts = opts || {};
    const teamRng = new S.PRNG('team' + seed); const rt = (n) => teamRng.int(n);
    const botRng = new S.PRNG('bot' + seed); const rb = (n) => botRng.int(n);
    const a = randomTeam(slots, rt, S), b = randomTeam(slots, rt, S);
    const bt = new S.Engine.Battle(S.env, S.data, { seed, rules: opts.rules || {}, teams: [{ name: 'A', slots: a }, { name: 'B', slots: b }] });
    let guard = 0;
    while (!bt.ended) {
        if (++guard > 2000) throw new Error('stuck: too many requests');
        const p = bt.pending;
        if (!p) throw new Error('no pending request but battle not ended');
        p.sides.forEach((si) => {
            const c = S.RandomBot.chooseRandom(bt, si, rb);
            if (c == null) throw new Error('bot got no request for side ' + si);
            const r = bt.choose(si, c);
            if (!r.ok) throw new Error('bot made an illegal choice: ' + r.error + ' ' + JSON.stringify(c));
        });
        checkInvariants(bt);
    }
    if (bt.turn > bt.rules.turnLimit) throw new Error('turn limit exceeded: ' + bt.turn);
    if (!(bt.winner === 0 || bt.winner === 1 || bt.winner === 'tie')) throw new Error('bad winner ' + bt.winner);
    return bt;
}

function runFuzz(n, start, opts) {
    const S = loadSim(); const slots = legalBuildSlots();
    const failures = []; const stats = { battles: 0, turns: 0, ties: 0, limit: 0, megas: 0, unimplemented: {} };
    for (let i = 0; i < n; i++) {
        const seed = (start || 1) + i;
        try {
            const bt = runOne(seed, slots, S, opts);
            stats.battles++; stats.turns += bt.turn; if (bt.winner === 'tie') stats.ties++;
            if (bt.turn >= bt.rules.turnLimit) stats.limit++;
            stats.megas += bt.sides.reduce((s, x) => s + (x.megaUsed ? 1 : 0), 0);
            bt.unimplemented.forEach((u) => { const k = u.kind + ':' + u.name; stats.unimplemented[k] = (stats.unimplemented[k] || 0) + 1; });
        } catch (e) { failures.push({ seed, error: e.stack.split('\n').slice(0, 4).join(' | ') }); if (failures.length >= 20) break; }
    }
    return { stats, failures, legalBuilds: slots.length };
}
module.exports = { runFuzz, runOne, legalBuildSlots, randomTeam, checkInvariants };
