/**
 * Build Analysis (Builds page): compact, data-driven notes for the main build.
 * Team-level analysis lives in js/team-report.js; this module only covers one set.
 * Requires analysis.js globals (getMonDb, getMonSpeed, detectRole, ...) and TeamReport.
 */
(function (global) {
    const BN = {};

    const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const ui = () => (global.TeamReport && global.TeamReport.ui) || null;
    const lbl = n => (ui() ? ui().label(n) : String(n || ''));

    function assetPrefix() { return typeof getAssetPrefix === 'function' ? getAssetPrefix() : '../'; }
    function asset(name) { return `${assetPrefix()}assets/${name}`; }

    function moveRef(name) {
        const k = norm(name);
        if (typeof movesMap !== 'undefined' && movesMap && movesMap[k]) return movesMap[k];
        if (typeof allMoves !== 'undefined') return allMoves.find(m => norm(m.name) === k) || null;
        return null;
    }

    function sprite(mon) {
        const p = norm(mon?.species) === 'meowsticm' ? { ...mon, species: 'Meowstic' } : mon;
        if (typeof getSpriteUrl === 'function') return getSpriteUrl(p);
        const slug = String(p?.species || '').toLowerCase().replace(/\./g, '').replace(/[^a-z0-9-]+/g, '-');
        return `https://play.pokemonshowdown.com/sprites/ani/${slug}.gif`;
    }
    BN.getStrategySpriteUrl = sprite;

    function metaTargets(format) {
        const cache = global._topPokemonsCache || null;
        if (!cache) return [];
        return (cache[format] || cache.Singles || []).slice(0, 12);
    }

    function metaDefender(name, format) {
        const builds = (typeof allBuilds !== 'undefined') ? allBuilds : [];
        const latest = typeof findLatestBuildForSpecies === 'function' ? findLatestBuildForSpecies(name, format, builds) : null;
        if (latest && typeof parseAnalysisBuild === 'function') return parseAnalysisBuild(latest.build);
        return null;
    }

    function moveTag(mv) {
        const k = mv.key;
        const has = list => list.includes(k);
        if (k === 'fakeout') return 'Fake Out';
        if (has(['tailwind', 'trickroom', 'icywind', 'electroweb'])) return 'Speed control';
        if (has(['followme', 'ragepowder'])) return 'Redirection';
        if (k === 'helpinghand') return 'Support';
        if (has(['protect', 'detect', 'spikyshield', 'kingsshield', 'banefulbunker', 'silktrap', 'burningbulwark'])) return 'Protect';
        if (has(['uturn', 'voltswitch', 'flipturn', 'partingshot', 'teleport'])) return 'Pivot';
        if (has(['swordsdance', 'calmmind', 'nastyplot', 'dragondance', 'quiverdance', 'bulkup', 'shellsmash', 'bellydrum'])) return 'Setup';
        if (has(['spore', 'sleeppowder', 'hypnosis', 'willowisp', 'thunderwave', 'toxic', 'glare', 'yawn'])) return 'Status';
        if (has(['reflect', 'lightscreen', 'auroraveil'])) return 'Screens';
        if (has(['recover', 'roost', 'softboiled', 'slackoff', 'synthesis', 'moonlight', 'wish', 'lifedew'])) return 'Recovery';
        if (has(['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'])) return 'Hazard';
        if (has(['taunt', 'encore'])) return 'Disruption';
        if (!mv.damaging) return 'Utility';
        if (mv.spread) return 'Spread';
        if (mv.priority > 0) return 'Priority';
        return mv.stab ? 'STAB' : 'Coverage';
    }

    /** Per-move results against the ranked meta (engine calc). */
    function calcMoves(mainMon, db, format) {
        const out = {};
        if (typeof BattleCalc === 'undefined' || typeof buildCalcStateFromSlot !== 'function' || !db) return out;
        const movesDb = (typeof allMoves !== 'undefined') ? allMoves : [];
        const field = getDefaultField(format);
        const attacker = buildCalcStateFromSlot(mainMon, 1, (typeof getMonDb === 'function' ? getMonDb(mainMon) : null) || db, movesDb);
        metaTargets(format).forEach(name => {
            const slot = metaDefender(name, format) || { species: name, item: '', ability: '', level: 50, nature: 'Bold', moves: ['Protect'], evs: { hp: 32, def: 2, spd: 32, atk: 0, spa: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } };
            const tDb = (typeof getEffectivePokemonData === 'function' && typeof allPokemon !== 'undefined') ? getEffectivePokemonData(slot, allPokemon) : null;
            if (!tDb) return;
            const defender = buildCalcStateFromSlot(slot, 2, tDb, movesDb);
            attacker.moves.forEach(move => {
                if (!move || move.name === 'None') return;
                let res;
                try { res = BattleCalc.calculateDamage(attacker, defender, move, field); } catch (e) { return; }
                if (!res || !(parseFloat(res.maxPercent) > 0)) return;
                const hp = BattleCalc.getEffectiveDefenderHp ? BattleCalc.getEffectiveDefenderHp(defender, field) : defender.stats.hp;
                const ko = BattleCalc.getKOChance(res.rolls, hp);
                const k = global.TeamReport.koInfo(ko);
                const rec = out[norm(move.name)] = out[norm(move.name)] || { ohko: [], twohko: [] };
                if (k.n === 1 && k.pct >= 50) rec.ohko.push(tDb.Name || name);
                else if (k.n === 2 && k.pct >= 50) rec.twohko.push(tDb.Name || name);
            });
        });
        return out;
    }

    function tags(list) { return list.map(t => `<span class="tr-chip">${esc(t)}</span>`).join(''); }

    function weaknessList(types) {
        if (typeof getEffectiveness !== 'function' || typeof TYPE_CHART === 'undefined') return { weak: [], resist: [] };
        const weak = [], resist = [];
        Object.keys(TYPE_CHART).filter(t => t !== 'Stellar').forEach(t => {
            const e = getEffectiveness(t, types);
            if (e > 1) weak.push(e >= 4 ? `${t} ×4` : t);
            else if (e < 1) resist.push(e === 0 ? `${t} (immune)` : t);
        });
        return { weak, resist };
    }

    function composeOverview(mainMon, db, roles, format, threats) {
        const U = ui();
        const stats = (typeof buildCalcStateFromSlot === 'function' && db) ? buildCalcStateFromSlot(mainMon, 2, db, (typeof allMoves !== 'undefined') ? allMoves : []).stats : {};
        const speed = typeof getMonSpeed === 'function' ? getMonSpeed(mainMon, db, format) : null;
        const types = [db?.Type_1, db?.Type_2].filter(t => t && t !== 'None');
        const { weak, resist } = weaknessList(types);
        let speedSub = 'Level 50';
        if (threats && threats.length && speed != null) {
            const known = threats.filter(t => t.threatSpeed != null);
            const faster = known.filter(t => speed > t.threatSpeed).length;
            const slower = known.filter(t => speed < t.threatSpeed).slice(0, 3).map(t => lbl(t.name));
            speedSub = `Outspeeds ${faster} of ${known.length} meta${slower.length ? ` · loses to ${slower.join(', ')}` : ''}`;
        }
        const isMega = /-Mega/i.test(db?.Name || '');
        const tiles = [
            U.tile('Speed', speed != null ? `${speed}` : '—', speedSub, ''),
            U.tile('Bulk', `${stats.hp || '–'} / ${stats.def || '–'} / ${stats.spd || '–'}`, 'HP / Def / SpD', ''),
            U.tile('Weak to', weak.length ? weak.slice(0, 4).join(', ') : 'Nothing', resist.length ? `Resists ${resist.slice(0, 4).join(', ')}` : 'No resistances', weak.length >= 4 ? 'warn' : ''),
            U.tile('Role', (roles || []).slice(0, 2).join(' · ') || 'Generalist', isMega ? 'Mega form (acts at Mega Speed)' : (mainMon.item || 'No item'), isMega ? '' : '')
        ];
        return U.grid(tiles, 4);
    }

    function composeSet(mainMon, db, format, calc) {
        const U = ui();
        const moves = (mainMon.moves || []).filter(Boolean);
        const types = [db?.Type_1, db?.Type_2].filter(t => t && t !== 'None').map(t => t.toLowerCase());
        const rows = moves.map(name => {
            const ref = moveRef(name) || {};
            const cat = String(ref.damage_class || ref.category || '').toLowerCase();
            const power = ref.power || 0;
            const type = ref.type || '';
            const mv = {
                key: norm(name), damaging: power > 0 && cat !== 'status',
                spread: (typeof BattleCalc !== 'undefined' && BattleCalc.MoveIndex && BattleCalc.MoveIndex.isSpread) ? !!BattleCalc.MoveIndex.isSpread(name) : (ref.tags || []).some(t => /all (opponents|pokemon)/i.test(t)),
                priority: ref.priority || 0, stab: types.includes(String(type).toLowerCase())
            };
            const c = calc[norm(name)];
            let result = '<span class="tr-dash">—</span>';
            if (mv.damaging && c) {
                const bits = [];
                if (c.ohko.length) bits.push(`<span class="tr-chip tr-chip--ko">OHKO ${esc(c.ohko.slice(0, 3).map(lbl).join(', '))}${c.ohko.length > 3 ? ` +${c.ohko.length - 3}` : ''}</span>`);
                if (c.twohko.length) bits.push(`<span class="tr-chip tr-chip--two">2HKO ${c.twohko.length}</span>`);
                if (bits.length) result = bits.join('');
            }
            return `<tr><td class="bn-mv">${type ? `<img src="${esc(U.typeIcon(type))}" alt="${esc(type)}">` : ''}${esc(name)}</td><td>${cat ? esc(cat.slice(0, 4)) : '—'}</td><td>${power || '—'}</td><td>${esc(moveTag(mv))}</td><td>${result}</td></tr>`;
        }).join('');
        const detail = [
            ['Item', mainMon.item && norm(mainMon.item) !== 'none' ? mainMon.item : 'None'],
            ['Ability', mainMon.ability || '—'],
            ['Nature', mainMon.nature || 'Serious'],
            ['EVs', typeof formatEvLine === 'function' ? formatEvLine(mainMon.evs) : '—']
        ];
        const detailCard = U.card('Set', `<ul class="bn-detail">${detail.map(([k, v]) => `<li><b>${esc(k)}</b><span>${esc(v)}</span></li>`).join('')}</ul>`);
        const moveCard = U.card('Moves', `<div class="bn-table-wrap"><table class="bn-table"><thead><tr><th>Move</th><th>Cat</th><th>BP</th><th>Role</th><th>Meta KOs</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No moves parsed</td></tr>'}</tbody></table></div>`);
        return `<div class="tr-row bn-set" style="--n:2">${detailCard}${moveCard}</div>`;
    }

    function composeChecks(mainMon, db, threats) {
        const U = ui();
        const types = [db?.Type_1, db?.Type_2].filter(t => t && t !== 'None');
        const { weak } = weaknessList(types);
        const weakBlock = weak.length ? weak.map(w => `<span class="tr-tchip tr-tchip--bad"><img src="${esc(U.typeIcon(w.split(' ')[0]))}" alt="">${esc(w)}</span>`).join('') : '<span class="tr-dash">none</span>';
        let html = `<div class="tr-typeblock"><span class="tr-typeblock__k">Weak to</span><div class="tr-typeblock__v">${weakBlock}</div></div>`;
        if (threats && threats.length) {
            const key = norm(mainMon.species);
            const hits = [];
            threats.forEach(t => {
                const h = (t.defensiveHits || []).find(d => norm(d.species) === key);
                if (!h) return;
                const k = global.TeamReport.koInfo(h.koLabel);
                if ((k.n === 1 || k.n === 2) && k.pct >= 50) hits.push({ name: t.name, move: h.move, k, faster: h.threatOutspeeds });
            });
            hits.sort((a, b) => a.k.n - b.k.n);
            const chips = hits.slice(0, 10).map(h => `<span class="tr-chip tr-chip--${h.k.n === 1 ? 'die' : 'two'}" title="${esc(h.move)}">${esc(lbl(h.name))}${h.faster ? ' ⚡' : ''} ${h.k.n === 1 ? 'OHKO' : '2HKO'}</span>`).join('');
            html += `<div class="tr-typeblock"><span class="tr-typeblock__k">Meta threats that KO it</span><div class="tr-typeblock__v">${chips || '<span class="tr-dash">none in the ranked pool</span>'}</div></div>`;
        }
        return html;
    }

    function composeAlternates(species, format, buildId) {
        if (typeof allBuilds === 'undefined') return '';
        const key = norm(species);
        const fmt = (format || 'Singles').toLowerCase();
        const alts = allBuilds.filter(b => norm(b.pokemon) === key && (b.format || 'Singles').toLowerCase() === fmt && String(b.id) !== String(buildId)).slice(0, 4);
        if (!alts.length) return '';
        const rows = alts.map(b => {
            const p = typeof parseAnalysisBuild === 'function' ? parseAnalysisBuild(b.build) : null;
            const item = p?.item && norm(p.item) !== 'none' ? p.item : 'no item';
            return `<li>Build #${esc(b.id)} — ${esc(item)} · ${esc((p?.moves || []).filter(Boolean).slice(0, 3).join(', ') || 'moves vary')}</li>`;
        }).join('');
        return `<ul class="tr-lines">${rows}</ul>`;
    }

    function setSection(sectionId, bodyId, html) {
        const body = document.getElementById(bodyId);
        const section = document.getElementById(sectionId) || body?.closest('.build-prose-section');
        if (body) body.innerHTML = html || '';
        if (section) section.style.display = (html && String(html).trim()) ? '' : 'none';
    }

    function safe(label, fn, fallback) {
        try { return fn(); } catch (err) { console.warn('BuildNarrative.' + label + ':', err); return fallback; }
    }

    BN.renderFullAnalysis = function (mainMon, activeMons, format, ctx, roles, options = {}) {
        const panel = document.getElementById('build-prose-panel');
        if (!panel || !mainMon?.species || !ui()) return;
        panel.style.display = 'block';
        const fmtEl = document.getElementById('build-prose-format');
        if (fmtEl) fmtEl.textContent = format;
        const db = typeof getMonDb === 'function' ? getMonDb(mainMon) : null;
        const mainRoles = roles[0] || [];
        const calc = safe('calc', () => calcMoves(mainMon, db, format), {});
        const titleEl = document.getElementById('build-prose-set-title');
        if (titleEl) titleEl.innerHTML = `<img src="${asset('move-physical.png')}" alt="">${esc(mainMon.item && norm(mainMon.item) !== 'none' ? mainMon.item : 'Standard')} set`;

        setSection('build-prose-section-overview', 'build-prose-overview', safe('overview', () => composeOverview(mainMon, db, mainRoles, format, null), ''));
        setSection('build-prose-section-set', 'build-prose-set', safe('set', () => composeSet(mainMon, db, format, calc), ''));
        setSection('build-prose-section-checks', 'build-prose-checks', safe('checks', () => composeChecks(mainMon, db, null), ''));
        setSection('build-prose-section-alternates', 'build-prose-alternates', safe('alts', () => composeAlternates(mainMon.species, format, options.buildId), ''));
    };

    /** Threat calcs arrive asynchronously: refresh the sections that use them. */
    BN.updateMetaSection = function (threats, format, mainMon, activeMons, roles) {
        if (!mainMon || !ui()) return;
        const db = typeof getMonDb === 'function' ? getMonDb(mainMon) : null;
        const ov = document.getElementById('build-prose-overview');
        if (ov) ov.innerHTML = safe('overview', () => composeOverview(mainMon, db, (roles && roles[0]) || [], format, threats), ov.innerHTML);
        const ck = document.getElementById('build-prose-checks');
        if (ck) ck.innerHTML = safe('checks', () => composeChecks(mainMon, db, threats), ck.innerHTML);
    };

    global.BuildNarrative = BN;
})(typeof globalThis !== 'undefined' ? globalThis : this);
