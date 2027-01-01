/**
 * Random legal-move bot (opponent mode "random", and the fuzz-test driver). Never makes an illegal choice:
 * every decision is picked from the engine's own request. Pure logic. UMD: Node + window.Sim.RandomBot.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.RandomBot = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    /** rand(n) -> integer in [0,n). Use a PRNG separate from the battle's so bots never disturb battle RNG. */
    function chooseRandom(battle, sideIdx, rand, opts) {
        opts = opts || {};
        const req = battle.getRequest(sideIdx);
        if (!req) return null;
        const pick = (a) => a[rand(a.length)];
        if (req.type === 'preview') {
            const idx = req.team.map((t) => t.teamIdx);
            for (let i = idx.length - 1; i > 0; i--) { const j = rand(i + 1); const t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
            const picked = idx.slice(0, req.bring);
            // must-bring Pokemon take the place of random picks, at random positions (leads included)
            (req.must || []).filter((m) => !picked.includes(m)).forEach((m) => {
                const free = picked.map((v, i) => (req.must.includes(v) ? -1 : i)).filter((i) => i >= 0);
                if (free.length) picked[free[rand(free.length)]] = m;
            });
            return picked;
        }
        if (req.type === 'switch') {
            const bench = req.bench.map((b) => b.teamIdx); const out = [];
            req.slots.forEach(() => out.push(null));
            const order = req.slots.map((_, i) => i);
            let k = 0;
            while (k < req.count) {
                const i = order[k]; const b = bench.splice(rand(bench.length), 1)[0];
                out[i] = b; k++;
            }
            return out;
        }
        const used = new Set(); let mega = false, tera = false, dmax = false;
        return req.active.map((a) => {
            if (!a) return null;
            if (a.forced) return { kind: 'forced' };
            const switches = req.bench.filter((b) => !used.has(b.teamIdx));
            if (a.canSwitch && switches.length && rand(100) < (opts.switchPct == null ? 12 : opts.switchPct)) {
                const b = pick(switches); used.add(b.teamIdx); return { kind: 'switch', teamIdx: b.teamIdx };
            }
            const usable = a.moves.filter((m) => !m.disabledReason);
            const m = usable.length ? pick(usable) : a.struggle;
            const d = { kind: 'move', moveIndex: m.index, target: m.needsTarget && m.targets.length ? pick(m.targets) : null, mega: false, tera: false, dynamax: false };
            if (a.canMega && !mega && rand(100) < 50) { d.mega = true; mega = true; }
            else if (a.canTera && !tera && !d.mega && rand(100) < 30) { d.tera = true; tera = true; }
            else if (a.canDynamax && !dmax && !d.mega && !d.tera && rand(100) < 30) { d.dynamax = true; dmax = true; }
            return d;
        });
    }
    return { chooseRandom };
});
