/**
 * PokePaste / Showdown-text parser (pure logic, no DOM).
 * Extracted from the Team Builder's parsePaste (teambuilder/index.html) with these differences:
 *  - no dependency on page globals (isChampionsMode, coerceEvs...) -> EVs are returned as written;
 *    the validator reports non-Champions spreads instead of silently rewriting them;
 *  - a missing/garbled Level line gives 50 instead of NaN;
 *  - tolerant of stray text after "<Nature> Nature".
 * UMD: Node (require) and browser (window.Sim.Paste).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.Paste = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const STAT_ALIASES = { hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spatk: 'spa', spd: 'spd', spdef: 'spd', spe: 'spe', spd_: 'spe', speed: 'spe' };
    const zeroStats = () => ({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });

    function parseStatLine(text, base, warnings, label) {
        const out = Object.assign({}, base);
        String(text).split('/').forEach((part) => {
            const m = /^\s*(\d+)\s*([A-Za-z.]+)\s*$/.exec(part);
            if (!m) { if (part.trim()) warnings.push('Could not read ' + label + ' part "' + part.trim() + '"'); return; }
            const key = STAT_ALIASES[m[2].toLowerCase().replace(/\./g, '')];
            if (!key) { warnings.push('Unknown stat "' + m[2] + '" in ' + label); return; }
            out[key] = parseInt(m[1], 10);
        });
        return out;
    }

    function parseBlock(block) {
        const warnings = [];
        const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        if (!lines.length) return null;
        const slot = {
            species: '', nickname: '', gender: null, item: '', ability: '', level: 50, shiny: false,
            tera: '', nature: 'Hardy', evs: zeroStats(), ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
            moves: [], warnings
        };
        let head = lines[0];
        const at = head.indexOf(' @ ');
        if (at >= 0) { slot.item = head.slice(at + 3).trim(); head = head.slice(0, at).trim(); }
        else if (/@\s*$/.test(head)) head = head.replace(/@\s*$/, '').trim();
        const g = /\s\((M|F)\)\s*$/.exec(head);
        if (g) { slot.gender = g[1]; head = head.slice(0, g.index).trim(); }
        const par = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(head); // "Nickname (Species)"
        if (par) { slot.nickname = par[1].trim(); slot.species = par[2].trim(); }
        else slot.species = head.trim();

        lines.slice(1).forEach((l) => {
            let m;
            if ((m = /^Ability:\s*(.+)$/i.exec(l))) slot.ability = m[1].trim();
            else if ((m = /^Level:\s*(\d+)/i.exec(l))) slot.level = parseInt(m[1], 10);
            else if (/^Level:/i.test(l)) warnings.push('Unreadable Level line "' + l + '", using 50');
            else if (/^Shiny:\s*Yes/i.test(l)) slot.shiny = true;
            else if ((m = /^Tera Type:\s*(.+)$/i.exec(l))) slot.tera = m[1].trim();
            else if ((m = /^EVs:\s*(.+)$/i.exec(l))) slot.evs = parseStatLine(m[1], zeroStats(), warnings, 'EVs');
            else if ((m = /^IVs:\s*(.+)$/i.exec(l))) slot.ivs = parseStatLine(m[1], slot.ivs, warnings, 'IVs');
            else if ((m = /^([A-Za-z]+)\s+Nature\b(.*)$/i.exec(l))) {
                slot.nature = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
                if (m[2] && m[2].trim()) warnings.push('Ignored text after nature: "' + m[2].trim() + '"');
            }
            else if (/^-/.test(l)) { const mv = l.replace(/^-\s*/, '').trim(); if (mv) slot.moves.push(mv); }
            else if (/^(Gender|Happiness|Hidden Power|Dynamax Level|Gigantamax):/i.test(l)) { /* irrelevant to the sim */ }
            else warnings.push('Ignored line: "' + l + '"');
        });
        if (!(slot.level >= 1 && slot.level <= 100)) { warnings.push('Level out of range, using 50'); slot.level = 50; }
        return slot;
    }

    /** Parse one or more Pokemon blocks separated by blank lines. Returns { slots, warnings }. */
    function parseTeam(text) {
        const blocks = String(text || '').split(/\r?\n\s*\r?\n/).map((b) => b.trim()).filter(Boolean);
        const slots = []; const warnings = [];
        blocks.forEach((b, i) => {
            const s = parseBlock(b);
            if (!s || !s.species) { warnings.push('Block ' + (i + 1) + ' has no species'); return; }
            s.warnings.forEach((w) => warnings.push(s.species + ': ' + w));
            slots.push(s);
        });
        return { slots, warnings };
    }
    return { parseTeam, parseBlock };
});
