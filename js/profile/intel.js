/**
 * Competitive Intelligence: finds weaknesses and habits in a player's recorded battles. Pure logic, UMD (window.PCGIntel).
 * Input: battle records (js/profile/analysis.js format, oldest or newest first). Every insight carries the numbers it is based on
 * and is only produced when there are enough games to say something (see MIN). Nothing is guessed: no records, no insights.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./analysis.js'));
    else root.PCGIntel = factory(root.PCGAnalysis);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (An) {
    'use strict';
    const MIN = { overall: 10, group: 5, mon: 8, switches: 10, habit: 10, trend: 40, losses: 5 };
    const pct = (w, n, d) => (n ? Math.round(((w + 0.5 * (d || 0)) / n) * 1000) / 10 : null);
    const tally = () => ({ n: 0, w: 0, l: 0, d: 0 });
    const add = (t, res) => { t.n++; t[res]++; return t; };
    const score = (t) => pct(t.w, t.n, t.d);
    const names = An.TAG_NAMES;
    const sevOrder = { warn: 0, info: 1, good: 2 };

    function analyze(records, opts) {
        opts = opts || {};
        const recs = (records || []).slice().sort((a, b) => a.ts - b.ts);
        const out = { sample: recs.length, enough: recs.length >= MIN.overall, insights: [], sections: {}, report: [], need: MIN.overall };
        if (!recs.length) return out;
        const all = tally(); recs.forEach((r) => add(all, r.res));
        const base = score(all); const gap = 15;
        out.sections.overall = { n: all.n, winPct: base, w: all.w, l: all.l, d: all.d };
        const push = (sev, id, title, detail, tip, evidence) => out.insights.push({ sev, id, title, detail, tip, evidence });

        // ---- matchups by opponent archetype
        const vs = {}; recs.forEach((r) => { (r.tags && r.tags.op || ['standard']).forEach((t) => add(vs[t] = vs[t] || tally(), r.res)); });
        const arche = Object.keys(vs).map((k) => ({ key: k, label: names[k] || k, n: vs[k].n, w: vs[k].w, l: vs[k].l, d: vs[k].d, winPct: score(vs[k]) })).sort((a, b) => b.n - a.n);
        out.sections.archetypes = arche;
        arche.filter((a) => a.n >= MIN.group && a.key !== 'standard').forEach((a) => {
            if (a.winPct <= base - gap && a.winPct <= 40) push('warn', 'arch-' + a.key, 'Struggling against ' + a.label + ' teams', 'You won ' + a.w + ' of ' + a.n + ' battles (' + a.winPct + '%) against teams built around ' + a.label + ', compared with ' + base + '% overall.',
                tipArchetype(a.key), { n: a.n, w: a.w, winPct: a.winPct });
            else if (a.winPct >= base + gap && a.winPct >= 60) push('good', 'arch-good-' + a.key, 'Strong against ' + a.label + ' teams', 'You won ' + a.w + ' of ' + a.n + ' (' + a.winPct + '%) against ' + a.label + ' teams.', 'Keep the plan that works here, and make sure your other matchups are as prepared.', { n: a.n, w: a.w, winPct: a.winPct });
        });

        // ---- leads
        const leads = {}; recs.forEach((r) => { const l = r.my.filter((m) => m.l).map((m) => m.s).sort(); if (l.length === 2) add(leads[l.join(' + ')] = leads[l.join(' + ')] || tally(), r.res); });
        const leadRows = Object.keys(leads).map((k) => ({ lead: k, n: leads[k].n, w: leads[k].w, l: leads[k].l, d: leads[k].d, winPct: score(leads[k]) })).sort((a, b) => b.n - a.n);
        out.sections.leads = leadRows;
        leadRows.filter((x) => x.n >= MIN.group).forEach((x) => {
            if (x.winPct <= base - gap && x.winPct <= 40) push('warn', 'lead-' + x.lead, 'Weak lead: ' + x.lead, 'This lead pair won ' + x.w + ' of ' + x.n + ' (' + x.winPct + '%), below your ' + base + '% overall.', 'Try a different pair at preview, or check which of your losses started with this lead against the same opposing leads.', { n: x.n, w: x.w, winPct: x.winPct });
            else if (x.winPct >= base + gap && x.winPct >= 60) push('good', 'lead-good-' + x.lead, 'Reliable lead: ' + x.lead, 'This pair won ' + x.w + ' of ' + x.n + ' (' + x.winPct + '%).', 'Lean on it when you are unsure what the opponent brings.', { n: x.n, w: x.w, winPct: x.winPct });
        });
        // lead against specific opposing leads
        const lvl = {}; recs.forEach((r) => { const m = r.my.filter((x) => x.l).map((x) => x.s).sort().join(' + '), o = r.op.filter((x) => x.l).map((x) => x.s).sort().join(' + '); if (m && o) add(lvl[m + ' vs ' + o] = lvl[m + ' vs ' + o] || tally(), r.res); });
        out.sections.leadMatchups = Object.keys(lvl).map((k) => ({ matchup: k, n: lvl[k].n, w: lvl[k].w, winPct: score(lvl[k]) })).filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, 15);

        // ---- predictability
        if (recs.length >= MIN.habit) {
            const recent = recs.slice(-30); const top = leadRows.length ? (() => { const c = {}; recent.forEach((r) => { const l = r.my.filter((m) => m.l).map((m) => m.s).sort().join(' + '); if (l) c[l] = (c[l] || 0) + 1; }); const k = Object.keys(c).sort((a, b) => c[b] - c[a])[0]; return k ? { lead: k, n: c[k] } : null; })() : null;
            if (top && top.n / recent.length >= 0.5 && recent.length >= MIN.habit) push('warn', 'predictable-lead', 'Predictable lead', 'You opened with ' + top.lead + ' in ' + top.n + ' of your last ' + recent.length + ' battles (' + Math.round(top.n / recent.length * 100) + '%).', 'Opponents who see your team preview can plan for it. Vary your leads, or bring a second plan with a different opening.', { n: top.n, of: recent.length });
            const t1 = {}; recent.forEach((r) => { if (r.t1 && r.t1.length) { const k = r.t1.slice().sort().join(' | '); t1[k] = (t1[k] || 0) + 1; } });
            const k1 = Object.keys(t1).sort((a, b) => t1[b] - t1[a])[0];
            if (k1 && t1[k1] >= Math.max(6, Math.ceil(recent.length * 0.5))) push('warn', 'predictable-turn1', 'Predictable first turn', 'Your turn-1 moves were identical in ' + t1[k1] + ' of your last ' + recent.length + ' battles: ' + k1 + '.', 'A repeated opening is easy to punish with a switch or Protect on the right turn. Mix in an alternative opening.', { n: t1[k1], of: recent.length });
            out.sections.turn1 = Object.keys(t1).map((k) => ({ plan: k, n: t1[k] })).sort((a, b) => b.n - a.n).slice(0, 8);
        }

        // ---- switching
        const sw = recs.reduce((a, r) => ({ n: a.n + ((r.sw && r.sw.n) || 0), bad: a.bad + ((r.sw && r.sw.bad) || 0) }), { n: 0, bad: 0 });
        out.sections.switching = { switches: sw.n, punished: sw.bad, perBattle: recs.length ? Math.round(sw.n / recs.length * 10) / 10 : 0, punishedPct: sw.n ? pct(sw.bad, sw.n) : null };
        if (sw.n >= MIN.switches && sw.bad / sw.n >= 0.35) push('warn', 'bad-switch', 'Switches are being punished', sw.bad + ' of your ' + sw.n + ' voluntary switches (' + pct(sw.bad, sw.n) + '%) cost the incoming Pokémon half its HP or its life that turn.', 'Switch into a resist or immunity you are sure about, or predict the target and use Protect instead of switching into a hit.', { n: sw.n, bad: sw.bad });
        if (recs.length >= 15 && sw.n / recs.length < 0.3) push('info', 'few-switches', 'You rarely switch', 'You made ' + sw.n + ' voluntary switches in ' + recs.length + ' battles.', 'Doubles rewards pivoting out of bad matchups. Look at your losses for turns where a switch was available.', { n: sw.n, of: recs.length });
        const losses = recs.filter((r) => r.res === 'l'), wins = recs.filter((r) => r.res === 'w');
        if (wins.length >= 5 && losses.length >= 5) {
            const avg = (arr) => arr.reduce((n, r) => n + ((r.sw && r.sw.n) || 0), 0) / arr.length;
            out.sections.switchingByResult = { win: Math.round(avg(wins) * 10) / 10, loss: Math.round(avg(losses) * 10) / 10 };
        }

        // ---- Pokémon that underperform
        const mons = {}; recs.forEach((r) => r.my.filter((m) => m.b).forEach((m) => add(mons[m.s] = mons[m.s] || tally(), r.res)));
        const monRows = Object.keys(mons).map((k) => ({ species: k, n: mons[k].n, w: mons[k].w, winPct: score(mons[k]) })).sort((a, b) => b.n - a.n);
        out.sections.pokemon = monRows;
        monRows.filter((m) => m.n >= MIN.mon).forEach((m) => {
            if (m.winPct <= base - gap && m.winPct <= 35) push('warn', 'mon-' + m.species, m.species + ' is not pulling its weight', 'You won ' + m.w + ' of ' + m.n + ' battles (' + m.winPct + '%) when you brought ' + m.species + ', against ' + base + '% overall.', 'Review its set and its role: is it bringing the speed control or damage the team needs, or can a different Pokémon fill that slot?', { n: m.n, w: m.w, winPct: m.winPct });
        });

        // ---- how you lose
        if (losses.length >= MIN.losses) {
            const killers = {}, causes = {}; let faints = 0;
            losses.forEach((r) => r.fo.forEach((f) => { faints++; if (f.k === 'm') { causes[f.by] = (causes[f.by] || 0) + 1; if (f.src) killers[f.src] = (killers[f.src] || 0) + 1; } }));
            const topC = Object.keys(causes).sort((a, b) => causes[b] - causes[a]).slice(0, 5).map((k) => ({ move: k, n: causes[k] }));
            const topK = Object.keys(killers).sort((a, b) => killers[b] - killers[a]).slice(0, 5).map((k) => ({ species: k, n: killers[k] }));
            out.sections.losses = { battles: losses.length, faints, moves: topC, pokemon: topK };
            if (topK[0] && topK[0].n >= 3 && topK[0].n / Math.max(1, faints) >= 0.2) push('warn', 'killer-' + topK[0].species, topK[0].species + ' keeps knocking you out', topK[0].species + ' scored ' + topK[0].n + ' of the ' + faints + ' knockouts against you in your ' + losses.length + ' losses.', 'Plan for it: keep a resist or a faster answer in the back, or target it first when it appears.', { n: topK[0].n, of: faints });
            if (topC[0] && topC[0].n >= 3 && topC[0].n / Math.max(1, faints) >= 0.2) push('warn', 'move-' + topC[0].move, topC[0].move + ' is behind many of your losses', topC[0].move + ' finished off ' + topC[0].n + ' of your ' + faints + ' Pokémon lost in defeats.', 'Check whether you can resist it, redirect it, or Protect at the right moment.', { n: topC[0].n, of: faints });
            const close = losses.filter((r) => r.ok.length >= 2).length;
            out.sections.closeLosses = { close, total: losses.length };
            if (losses.length >= 8 && close / losses.length >= 0.5) push('info', 'close-losses', 'Many of your losses were close', close + ' of ' + losses.length + ' losses came after you had already knocked out at least two of their Pokémon.', 'Small edges decide these games: preserve HP on your lead, and avoid trading your win condition early.', { n: close, of: losses.length });
            const dd = losses.reduce((a, r) => ({ d: a.d + r.my.reduce((n, m) => n + (m.d || 0), 0), t: a.t + r.my.reduce((n, m) => n + (m.t || 0), 0) }), { d: 0, t: 0 });
            if (dd.t > 0) out.sections.damageInLosses = { dealt: Math.round(dd.d / losses.length / 4), taken: Math.round(dd.t / losses.length / 4) };
        }

        // ---- conduct / time
        const ff = recs.filter((r) => r.ff).length; const to = recs.filter((r) => r.why === 'timeout-loss').length;
        if (recs.length >= MIN.habit && ff / recs.length >= 0.1) push('warn', 'forfeits', 'You forfeit a lot', ff + ' of your ' + recs.length + ' battles ended in a forfeit or resignation.', 'Close games are often winnable: speed-control and Protect turns can swing them, and forfeits cost the same rating as a loss.', { n: ff, of: recs.length });
        if (to >= 3) push('warn', 'timeouts', 'Running out of time', 'You lost ' + to + ' battles by running out of time.', 'Decide your moves earlier. The first turn and forced switches are the usual time sinks.', { n: to });

        // ---- stronger opponents and trend
        const hi = tally(); recs.filter((r) => r.mode === 'ranked' && r.rt && r.opp && r.opp.r != null && r.opp.r - r.rt.b > 50).forEach((r) => add(hi, r.res));
        out.sections.higher = { n: hi.n, w: hi.w, winPct: hi.n ? score(hi) : null };
        if (hi.n >= MIN.group && score(hi) <= 25) push('info', 'vs-higher', 'Higher-rated opponents are a wall', 'You won ' + hi.w + ' of ' + hi.n + ' ranked battles against opponents rated 50+ above you.', 'These games are where your habits get exposed. Review them first; the Intelligence tab lists which Pokémon and moves beat you.', { n: hi.n, w: hi.w });
        if (recs.length >= MIN.trend) {
            const last = recs.slice(-20), prev = recs.slice(-40, -20); const a = pct(last.filter((r) => r.res === 'w').length, 20), b = pct(prev.filter((r) => r.res === 'w').length, 20);
            out.sections.trend = { recent: a, before: b };
            if (a - b >= 15) push('good', 'trend-up', 'You are improving', 'Your last 20 battles: ' + a + '% wins, up from ' + b + '% in the 20 before.', 'Note what changed (team, leads, opponents) and keep it.', { recent: a, before: b });
            else if (b - a >= 15) push('warn', 'trend-down', 'Results have dipped recently', 'Your last 20 battles: ' + a + '% wins, down from ' + b + '% in the 20 before.', 'Check whether you changed your team or leads, or whether a particular opponent archetype is beating you right now.', { recent: a, before: b });
        }
        out.insights.sort((x, y) => sevOrder[x.sev] - sevOrder[y.sev] || (y.evidence.n || 0) - (x.evidence.n || 0));
        out.report = buildReport(out, recs, base);
        return out;
    }
    function tipArchetype(k) {
        return ({ rain: 'Bring Electric/Grass coverage or your own weather, and watch for Swift Swim sweepers.', sun: 'Water or Rock coverage helps, and ending the weather early blunts their damage.', sand: 'Keep a Water/Grass/Ground answer ready and check which of your Pokémon is chipped by sand.',
            snow: 'Fire/Fighting/Steel coverage matters, and watch for Slush Rush and Aurora Veil.', trickroom: 'Pack Taunt, Imprison or a fast Fake Out user, or switch to slow bulky attackers of your own.', tailwind: 'Fake Out their setter turn 1, or carry your own speed control.',
            terrain: 'Know which terrain boosts their attackers and consider a counter-terrain or Pokémon that ignore it.', redirect: 'Redirection soaks your best hit: use spread moves or target the redirector first.', screens: 'Bring Brick Break/Defog-style removal or hit them with Psychic Fangs.',
            fakeout: 'Protect or a Ghost-type switch absorbs Fake Out; plan your turn-1 around it.', speedcontrol: 'Their speed control reorders the game: use Taunt, faster speed tiers or Own speed control.' }[k]) || 'Look at your losses against these teams: what did their lead do on turn 1, and what could you have done differently?';
    }
    function buildReport(out, recs, base) {
        const lines = []; lines.push('Based on your last ' + recs.length + ' recorded battles you won ' + base + '% of games.');
        const warn = out.insights.filter((i) => i.sev === 'warn'), good = out.insights.filter((i) => i.sev === 'good');
        if (!out.enough) lines.push('Play ' + (out.need - recs.length) + ' more battle' + (out.need - recs.length === 1 ? '' : 's') + ' to unlock reliable pattern detection; below ' + out.need + ' games the numbers are too noisy.');
        warn.slice(0, 3).forEach((i) => lines.push('Work on: ' + i.title + '. ' + i.detail));
        good.slice(0, 2).forEach((i) => lines.push('Strength: ' + i.title + '. ' + i.detail));
        if (out.enough && !warn.length) lines.push('No clear recurring weakness shows up in this sample. Keep playing, and check again as more battles are recorded.');
        return lines;
    }
    return { analyze, MIN };
});
