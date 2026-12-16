/**
 * Simulator tab UI (DOM). All battle logic lives in the engine; all non-DOM UI logic lives in viewmodel.js.
 * The DOM, data, calc env and download function are injected so the whole UI can be smoke-tested in Node with a fake DOM.
 * UMD: Node (require) and browser (window.Sim.App).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./viewmodel.js'), require('../prng.js'));
    else { root.Sim = root.Sim || {}; root.Sim.App = factory(root.Sim.ViewModel, root.Sim.PRNG); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (VM, PRNG) {
    'use strict';
    const STAT = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', acc: 'Acc', eva: 'Eva' };
    const STATUS = { brn: 'BRN', par: 'PAR', psn: 'PSN', tox: 'TOX', slp: 'SLP', frz: 'FRZ' };
    const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
    // nature -> [boosted stat, lowered stat]
    const NATURE = { adamant: ['atk', 'spa'], bold: ['def', 'atk'], brave: ['atk', 'spe'], calm: ['spd', 'atk'], careful: ['spd', 'spa'], gentle: ['spd', 'def'], hasty: ['spe', 'def'], impish: ['def', 'spa'], jolly: ['spe', 'spa'], lax: ['def', 'spd'], lonely: ['atk', 'def'], mild: ['spa', 'def'], modest: ['spa', 'atk'], naive: ['spe', 'spd'], naughty: ['atk', 'spd'], quiet: ['spa', 'spe'], rash: ['spa', 'spd'], relaxed: ['def', 'spe'], sassy: ['spd', 'spe'], timid: ['spe', 'atk'] };
    const weatherKind = (t) => { t = String(t || '').toLowerCase(); return /rain|drizzle/.test(t) ? 'rain' : /sun|drought/.test(t) ? 'sun' : /sand/.test(t) ? 'sand' : /snow|hail/.test(t) ? 'snow' : 'other'; };

    class App {
        constructor(o) {
            this.doc = o.doc; this.root = o.root; this.env = o.env; this.data = o.data; this.library = o.library || []; this.download = o.download || function () {};
            this.announceEl = o.announce || null; this.ai = o.ai || null; this.reduced = !!o.reducedMotion; this.win = o.win || (typeof window !== 'undefined' ? window : {});
            this.screen = 'setup'; this.seed = VM.randomSeed(); this.mode = 'random'; this.tera = false; this.errors = []; this.session = null; this.replayer = null;
            this.draft = null; this.showPreview = false; this.pass = null; this.logLimit = 3; this.previewPick = []; this.lastLogLen = 0;
            this.aiKind = this.ai && this.ai.isHybrid ? 'hybrid' : 'heuristic'; this.sideAI = [this.aiKind, 'heuristic'];
            this.sheet = 'closed'; this.hideFoe = false; this.teamNames = ['', ''];
            this.batch = { n: 100, opp: 'all', run: null, running: false, randomSeeds: false, statsTeam: 0, listOpen: false, error: '', skipped: 0, label: '' }; this.batchEl = null;
            this.sel = [this._newSel(), this._newSel()];
            this.lib = VM.libraryBuilds(this.data, 'Doubles'); this.best = VM.bestTeams(this.data, 'Doubles'); this.saved = VM.savedTeams(this.data, this.library);
        }
        _newSel() { return { mode: 'best', ids: [], best: 0, saved: 0, paste: '', filter: '', random: null }; }

        // -------------------------------------------------------------- tiny DOM helper
        h(tag, attrs, kids) {
            const e = this.doc.createElement(tag); attrs = attrs || {};
            Object.keys(attrs).forEach((k) => {
                const v = attrs[k]; if (v === null || v === undefined || v === false) return;
                if (k === 'class') e.className = v; else if (k === 'text') e.textContent = String(v);
                else if (k === 'on') Object.keys(v).forEach((ev) => e.addEventListener(ev, v[ev]));
                else if (k === 'value') e.value = v; else if (k === 'checked') e.checked = true;
                else if (k === 'disabled') { e.disabled = true; e.setAttribute('disabled', ''); }
                else e.setAttribute(k, v === true ? '' : String(v));
            });
            (Array.isArray(kids) ? kids : kids == null ? [] : [kids]).forEach((c) => this._add(e, c));
            return e;
        }
        _add(e, c) { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) { c.forEach((x) => this._add(e, x)); return; } e.appendChild(typeof c === 'string' || typeof c === 'number' ? this.doc.createTextNode(String(c)) : c); }
        btn(text, onClick, attrs) { return this.h('button', Object.assign({ type: 'button', class: 'sim-btn', on: { click: onClick } }, attrs || {}), text); }
        say(text) { if (this.announceEl) this.announceEl.textContent = text; }
        /** Same resolver and fallback chain as the Builds page (js/mega-sprites.js); `item` switches a Mega Stone holder to its mega form. */
        spriteUrl(name, back, item) {
            const MS = this.win.MegaSprites;
            if (MS && MS.spriteUrl) { try { return MS.spriteUrl(name, { item: item || '', back: !!back }); } catch (e) { /* fall through */ } }
            const D = this.win.DexShared;
            if (D) { for (const k of ['getSpriteUrl', 'spriteUrl', 'getSprite']) { if (typeof D[k] === 'function') { try { const u = D[k](name); if (typeof u === 'string' && u) return u; } catch (e) { /* fall through */ } } } }
            return 'https://play.pokemonshowdown.com/sprites/' + (back ? 'ani-back' : 'ani') + '/' + slug(name).replace('-mega-', '-mega').replace(/-/g, '') + '.gif';
        }
        /** <img> for a Pokemon: src from spriteUrl() plus an error handler that walks the fallback chain. */
        spriteImg(name, attrs, item, back) {
            const img = this.h('img', Object.assign({ src: this.spriteUrl(name, back, item), alt: '', class: 'sim-sprite' }, attrs || {}));
            const MS = this.win.MegaSprites;
            if (MS && MS.spriteError && img.addEventListener) img.addEventListener('error', () => MS.spriteError(img, name, { item: item || '', back: !!back }));
            return img;
        }

        // -------------------------------------------------------------- render dispatch
        render() {
            this.root.textContent = '';
            const view = this.screen === 'setup' ? this.viewSetup() : this.screen === 'preview' ? this.viewPreview() : this.screen === 'battle' ? this.viewBattle()
                : this.screen === 'result' ? this.viewResult() : this.viewReplay();
            this.root.appendChild(view);
            const lg = this.root.querySelector ? this.root.querySelector('[data-log]') : null; if (lg) lg.scrollTop = lg.scrollHeight;
            const af = this.root.querySelector ? this.root.querySelector('[data-autofocus]') : null; if (af && af.focus) af.focus();
        }
        go(screen) { this.screen = screen; this.render(); }

        // -------------------------------------------------------------- setup
        teamFor(i) {
            const s = this.sel[i];
            if (s.mode === 'library') return VM.fromBuildIds(this.data, s.ids);
            if (s.mode === 'best') { const b = this.best[s.best]; return b ? { slots: b.slots, validation: b.validation } : { slots: [], validation: { ok: false, errors: ['No best teams available'] } }; }
            if (s.mode === 'saved') { const t = this.saved[s.saved]; return t ? { slots: t.slots, validation: t.validation, warnings: t.parseWarnings } : { slots: [], validation: { ok: false, errors: ['No saved teams in the Team Builder yet'] } }; }
            if (s.mode === 'random') return s.random ? { slots: s.random, validation: require_validate(this, s.random) } : { slots: [], validation: { ok: false, errors: ['Press "Roll a random team"'] } };
            const r = VM.fromPaste(this.data, s.paste); return { slots: r.slots, validation: r.validation, warnings: r.parseWarnings };
        }
        roll(i) { const rng = new PRNG('roll:' + this.seed + ':' + i + ':' + Date.now()); this.sel[i].random = VM.randomLegalTeam(this.data, (n) => rng.int(n), 6); this.render(); }
        viewSetup() {
            const h = this.h.bind(this);
            const seedInput = h('input', { type: 'text', class: 'sim-input', value: this.seed, 'aria-label': 'Random seed' }); seedInput.addEventListener('input', () => { this.seed = seedInput.value; });
            const rules = h('div', { class: 'sim-rules' }, [
                h('label', { class: 'sim-field' }, ['Seed ', seedInput]),
                this.btn('New seed', () => { this.seed = VM.randomSeed(); this.render(); }),
                h('label', { class: 'sim-field' }, ['Opponent ', (() => {
                    const sel = h('select', { class: 'sim-input', 'aria-label': 'Opponent type' }, [
                        h('option', { value: 'random', text: 'Random legal-move bot' })].concat(this.aiChoices().filter((c) => c.id !== 'random').map((c) => h('option', { value: 'ai:' + c.id, text: c.name })), [h('option', { value: 'hotseat', text: 'Hot-seat (you control both sides)' })]));
                    sel.value = this.mode === 'ai' ? 'ai:' + this.aiKind : this.mode; sel.addEventListener('change', () => { const [mode, kind] = sel.value.split(':'); this.mode = mode; if (kind) this.aiKind = kind; this.render(); }); return sel;
                })()]),
                h('label', { class: 'sim-field sim-check' }, [(() => { const c = h('input', { type: 'checkbox', checked: this.tera, 'aria-label': 'Terastallization allowed' }); c.addEventListener('change', () => { this.tera = c.checked; }); return c; })(), ' Terastallization allowed']),
            ]);
            const pickers = h('div', { class: 'sim-grid2' }, [0, 1].map((i) => this.viewPicker(i)));
            const errs = this.errors.length ? h('div', { class: 'sim-errors', role: 'alert' }, [h('strong', { text: 'Fix these first:' }), h('ul', {}, this.errors.map((e) => h('li', { text: e })))]) : null;
            const replay = h('details', { class: 'sim-card' }, [h('summary', { text: 'Load a replay' }), h('p', { text: 'Paste a replay JSON (exported from a finished battle) or choose a file.' }), (() => {
                const ta = h('textarea', { class: 'sim-input sim-paste', rows: 4, 'aria-label': 'Replay JSON' }); const msg = h('p', { class: 'sim-error', role: 'alert' });
                const run = (text) => { try { this.loadReplay(text); } catch (e) { msg.textContent = e.message; } };
                const file = h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Replay file' });
                file.addEventListener('change', () => { const f = file.files && file.files[0]; if (!f) return; const r = new this.win.FileReader(); r.onload = () => run(String(r.result)); r.readAsText(f); });
                return h('div', {}, [ta, this.btn('Open replay', () => run(ta.value)), file, msg]);
            })()]);
            return h('div', { class: 'sim-screen' }, [h('section', { class: 'sim-card' }, [h('h2', { text: 'Battle setup' }), rules, pickers, errs,
                h('div', { class: 'sim-actions' }, [this.btn('Start battle', () => this.start(), { class: 'sim-btn primary', 'data-autofocus': '1' })])]), this.viewBatch(), replay]);
        }
        viewPicker(i) {
            const h = this.h.bind(this); const s = this.sel[i]; const mode = this.mode;
            const title = i === 0 ? 'Your team' : (mode === 'hotseat' ? 'Player 2 team' : 'Opponent team');
            const modeSel = h('select', { class: 'sim-input', 'aria-label': title + ' source' }, [['best', 'Best teams'], ['library', 'Builds library'], ['saved', 'Saved (Team Builder)'], ['paste', 'Paste (PokePaste)'], ['random', 'Random legal team']].map(([v, t]) => h('option', { value: v, text: t })));
            modeSel.value = s.mode; modeSel.addEventListener('change', () => { s.mode = modeSel.value; this.render(); });
            let body;
            if (s.mode === 'best') { const sel = h('select', { class: 'sim-input', 'aria-label': 'Best team' }, this.best.map((b, k) => h('option', { value: k, text: b.name }))); sel.value = String(s.best); sel.addEventListener('change', () => { s.best = +sel.value; this.render(); }); body = sel; }
            else if (s.mode === 'saved') { if (!this.saved.length) body = h('p', { class: 'sim-muted', text: 'No saved teams yet. Save one in the Team Builder first.' }); else { const sel = h('select', { class: 'sim-input', 'aria-label': 'Saved team' }, this.saved.map((b, k) => h('option', { value: k, text: b.name }))); sel.value = String(s.saved); sel.addEventListener('change', () => { s.saved = +sel.value; this.render(); }); body = sel; } }
            else if (s.mode === 'paste') { const ta = h('textarea', { class: 'sim-input sim-paste', rows: 8, placeholder: 'Paste a PokePaste / Showdown team here', 'aria-label': 'PokePaste' }); ta.value = s.paste; ta.addEventListener('input', () => { s.paste = ta.value; }); body = h('div', {}, [ta, this.btn('Check team', () => this.render())]); }
            else if (s.mode === 'random') body = this.btn('Roll a random team', () => this.roll(i));
            else {
                const list = h('div', { class: 'sim-list', role: 'group', 'aria-label': 'Library builds' });
                const fill = () => {
                    list.textContent = ''; const q = s.filter.toLowerCase();
                    this.lib.filter((b) => !q || b.pokemon.toLowerCase().includes(q)).forEach((b) => {
                        const cb = h('input', { type: 'checkbox', checked: s.ids.includes(String(b.id)), disabled: !b.legal || (!s.ids.includes(String(b.id)) && s.ids.length >= 6) });
                        cb.addEventListener('change', () => { const id = String(b.id); if (cb.checked) { if (s.ids.length < 6) s.ids.push(id); } else s.ids = s.ids.filter((x) => x !== id); this.render(); });
                        list.appendChild(h('label', { class: 'sim-row' + (b.legal ? '' : ' illegal'), title: b.legal ? '' : b.errors.join('; ') }, [cb, ' ', b.pokemon, b.isMeta ? h('span', { class: 'sim-tag', text: 'meta' }) : null, b.legal ? null : h('span', { class: 'sim-why', text: ' unavailable: ' + b.errors[0] })]));
                    });
                };
                const f = h('input', { type: 'search', class: 'sim-input', placeholder: 'Filter by Pokemon', 'aria-label': 'Filter builds' }); f.value = s.filter; f.addEventListener('input', () => { s.filter = f.value; fill(); });
                fill(); body = h('div', {}, [f, h('p', { class: 'sim-muted', text: s.ids.length + ' / 6 chosen' }), list]);
            }
            const t = this.teamFor(i); const v = t.validation;
            const strip = t.slots.length ? h('div', { class: 'sim-team-sprites', 'aria-hidden': 'true' }, t.slots.map((x) => h('span', { class: 'sim-team-mon', title: x.species }, this.spriteImg(x.species, { loading: 'lazy' }, x.item)))) : null;
            const summary = h('div', { class: 'sim-summary' }, [strip, h('strong', { text: t.slots.length + ' Pokemon: ' }), t.slots.map((x) => x.species).join(', ') || 'none',
                v.ok ? h('p', { class: 'sim-ok', text: 'Legal' }) : h('ul', { class: 'sim-bad' }, v.errors.slice(0, 6).map((e) => h('li', { text: e }))), (v.errors.length > 6 ? h('p', { class: 'sim-muted', text: '…and ' + (v.errors.length - 6) + ' more' }) : null)]);
            return h('section', { class: 'sim-card' }, [h('h3', { text: title }), h('label', { class: 'sim-field' }, ['Team source ', modeSel]), body, summary]);
        }
        start() {
            this.errors = [];
            const teams = [0, 1].map((i) => this.teamFor(i));
            teams.forEach((t, i) => { if (!t.validation.ok) t.validation.errors.slice(0, 8).forEach((e) => this.errors.push((i === 0 ? 'Your team: ' : 'Opponent team: ') + e)); });
            if (this.errors.length) { this.say('Teams are not ready: ' + this.errors.length + ' problems.'); this.render(); return; }
            this.teamNames = [0, 1].map((i) => { const x = this.sel[i]; return x.mode === 'best' ? ((this.best[x.best] || {}).name || '') : x.mode === 'saved' ? ((this.saved[x.saved] || {}).name || 'Saved team') : x.mode === 'library' ? 'Library builds' : x.mode === 'paste' ? 'Pasted team' : 'Random team'; });
            const setup = { seed: this.seed, mode: this.mode, rules: { tera: this.tera }, teams: [{ name: 'You', slots: teams[0].slots }, { name: this.mode === 'hotseat' ? 'Player 2' : 'Opponent', slots: teams[1].slots }] };
            if (this.mode === 'hotseat') setup.teams[0].name = 'Player 1';
            this.session = new VM.Session(this.env, this.data, setup, { ai: this.agent(this.aiKind) }); this.session.onBot = () => this.afterChange(); this.draft = null; this.previewPick = []; this.pass = null; this.passed1 = false; this.lastLogLen = 0; this.flash = null;
            this.afterChange();
        }


        // -------------------------------------------------------------- batch simulation (AI vs AI)
        teamLabel(i) { const x = this.sel[i]; return x.mode === 'best' ? ((this.best[x.best] || {}).name || 'Best team') : x.mode === 'saved' ? ((this.saved[x.saved] || {}).name || 'Saved team') : x.mode === 'library' ? 'Library builds' : x.mode === 'paste' ? 'Pasted team' : 'Random team'; }
        aiChoices() {
            const hybrid = this.ai && this.ai.isHybrid ? this.ai : null;
            const heur = (globalThis.Sim && globalThis.Sim.HeuristicAI) || (hybrid ? null : this.ai);
            const as = (mode) => ({ choose: (bt, side, rand) => hybrid.choose(bt, side, rand, { mode }) });
            const list = [];
            if (hybrid) list.push({ id: 'hybrid', name: 'Hybrid AI', ai: as('search') });
            if (hybrid && hybrid.hasPolicy()) list.push({ id: 'fast', name: 'Hybrid AI (fast, policy only)', ai: as('policy') });
            if (heur) list.push({ id: 'heuristic', name: 'Heuristic AI', ai: heur });
            list.push({ id: 'random', name: 'Random bot', ai: VM.randomAI });
            return list;
        }
        choice(id) { const l = this.aiChoices(); return l.find((c) => c.id === id) || l[0]; }
        agent(id) { return this.choice(id).ai; }
        viewBatch() { const el = this.h('section', { class: 'sim-card', 'aria-label': 'Batch simulation' }); this.batchEl = el; this.fillBatch(el); return el; }
        renderBatch() { if (this.batchEl) this.fillBatch(this.batchEl); }
        fillBatch(el) {
            const h = this.h.bind(this); const b = this.batch; el.textContent = '';
            const nIn = h('input', { type: 'number', class: 'sim-input', min: 1, step: 1, value: b.n, 'aria-label': 'Number of matches', disabled: b.running });
            nIn.addEventListener('input', () => { const v = Math.floor(Number(nIn.value)); b.n = v >= 1 ? v : 1; });
            const rnd = h('input', { type: 'checkbox', checked: b.randomSeeds, disabled: b.running }); rnd.addEventListener('change', () => { b.randomSeeds = rnd.checked; });
            const oppSel = h('select', { class: 'sim-input', 'aria-label': 'Opponent best teams', disabled: b.running }, [h('option', { value: 'all', text: 'All best teams (matches split evenly)' })].concat(this.best.map((t, k) => h('option', { value: String(k), text: t.name }))));
            oppSel.value = String(b.opp); oppSel.addEventListener('change', () => { b.opp = oppSel.value; });
            const go = b.running ? this.btn('Stop', () => this.cancelBatch()) : this.btn('Run simulation', () => this.startBatch(), { class: 'sim-btn primary', disabled: !this.ai || !this.best.length });
            const kids = [h('h3', { text: 'Batch simulation (AI vs AI)' }),
                h('p', { class: 'sim-muted', text: 'Your team (chosen above) plays the best teams, with the AI you pick for each side. The Hybrid AI thinks for about 0.2 s per turn and its games do not repeat exactly from a seed. Sides alternate between matches so neither team gets a seat advantage. Results use the seed above and the Terastallization setting.' }),
                h('div', { class: 'sim-rules' }, [h('label', { class: 'sim-field' }, ['Matches ', nIn]), h('label', { class: 'sim-check' }, [rnd, ' New random seed every battle']), h('label', { class: 'sim-field' }, ['Opponents ', oppSel])].concat([0, 1].map((k) => {
                    const label = k ? 'Opponent AI' : 'Your team AI';
                    const s = h('select', { class: 'sim-input', 'aria-label': label, disabled: b.running }, this.aiChoices().map((c) => h('option', { value: c.id, text: c.name })));
                    s.value = this.choice(this.sideAI[k]).id; s.addEventListener('change', () => { this.sideAI[k] = s.value; });
                    return h('label', { class: 'sim-field' }, [label + ' ', s]);
                }), [go]))];
            if (!this.ai) kids.push(h('p', { class: 'sim-error', role: 'alert', text: 'No AI is loaded on this page.' }));
            else if (!this.best.length) kids.push(h('p', { class: 'sim-muted', text: 'No best teams are available to play against.' }));
            if (b.error) kids.push(h('p', { class: 'sim-error', role: 'alert', text: b.error }));
            if (b.run) kids.push(this.viewBatchResults(b));
            el.appendChild(h('div', {}, kids));
        }
        viewBatchResults(b) {
            const h = this.h.bind(this); const sm = b.run.summary(); const pct = (x) => (x * 100).toFixed(1) + '%';
            const bar = (x) => h('span', { class: 'sim-bar', 'aria-hidden': 'true' }, h('span', { class: 'sim-bar-fill', style: 'width:' + Math.round(x * 100) + '%' }));
            const row = (r, cls) => h('tr', { class: cls || '' }, [h('th', { scope: 'row', text: r.name }), h('td', { text: r.played }), h('td', { text: r.wins }), h('td', { text: r.losses }), h('td', { text: r.ties }), h('td', {}, [pct(r.winRate), ' ', bar(r.winRate)]), h('td', { text: r.avgTurns.toFixed(1) })]);
            const head = h('tr', {}, ['Opponent', 'Played', 'Won', 'Lost', 'Tied', 'Win rate', 'Avg turns'].map((t) => h('th', { scope: 'col', text: t })));
            const status = h('p', { role: 'status', 'aria-live': 'polite', class: sm.finished ? 'sim-ok' : 'sim-muted', text: (sm.finished ? 'Finished: ' : 'Running: ') + sm.done + ' / ' + sm.total + ' matches. ' + b.label + (sm.finished ? ' won ' + pct(sm.overall.winRate) + ' of its matches.' : '') });
            const prog = h('progress', { max: sm.total, value: sm.done, 'aria-label': 'Batch progress' });
            const list = b.run.matches.map((m) => h('li', { text: '#' + (m.index + 1) + ' vs ' + m.opponent + ' (you on side ' + (m.ourSide + 1) + '): ' + (m.error ? 'error - ' + m.error : m.outcome + ' in ' + m.turns + ' turns') + ' | seed ' + m.seed }));
            const now = b.usesHybrid && b.base ? this.ai.stats : null;
            const used = now ? 'Hybrid move turns: ' + (now.searched - b.base.searched) + ' decided by the Hybrid AI, ' + (now.fallback - b.base.fallback) + ' handed to the Heuristic AI.' : '';
            return h('div', { class: 'sim-batch-results' }, [status, h('p', { class: 'sim-muted', text: b.matchup + '. ' + used }), sm.finished ? null : prog,
                h('table', { class: 'sim-table' }, [h('caption', { class: 'sim-muted', text: b.label + ' - ' + (b.run.opps.length > 1 ? 'all best teams' : b.run.opps[0].name) }), h('thead', {}, head), h('tbody', {}, sm.rows.map((r) => row(r)).concat(sm.rows.length > 1 ? [row(sm.overall, 'sim-total')] : []))]),
                b.skipped ? h('p', { class: 'sim-muted', text: b.skipped + ' best team(s) skipped because they are not legal.' }) : null,
                sm.overall.errors ? h('p', { class: 'sim-error', role: 'alert', text: sm.overall.errors + ' match(es) failed and are not counted. First error: ' + sm.firstError }) : null,
                this.viewBatchStats(b),
                (() => { const d = h('details', { open: b.listOpen }, [h('summary', { text: 'Every match (first 300)' }), h('ol', { class: 'sim-matchlist' }, list)]); d.addEventListener('toggle', () => { b.listOpen = !!d.open; }); return d; })()]);
        }
        chart(title, items, fmt, max) {
            const h = this.h.bind(this); const top = max || Math.max(1e-9, ...items.map((x) => x.value));
            return h('figure', { class: 'sim-chart' }, [h('figcaption', { text: title })].concat(items.slice().sort((a, c) => c.value - a.value).map((x) => h('div', { class: 'sim-chart-row' }, [
                h('span', { class: 'sim-chart-name', title: x.name, text: x.name }), h('span', { class: 'sim-chart-track', 'aria-hidden': 'true' }, h('span', { class: 'sim-bar-fill', style: 'width:' + (x.value / top * 100).toFixed(1) + '%' })), h('span', { class: 'sim-chart-val', text: fmt(x) })]))));
        }
        viewBatchStats(b) {
            const h = this.h.bind(this); const all = b.run.teamStats; const ts = all[b.statsTeam] || all[0];
            if (!ts.games) return null;
            const sel = h('select', { class: 'sim-input', 'aria-label': 'Statistics for team' }, all.map((t, k) => h('option', { value: String(k), text: t.name })));
            sel.value = String(all.indexOf(ts)); sel.addEventListener('change', () => { b.statsTeam = +sel.value; this.renderBatch(); });
            const pct = (v) => Math.round(v * 100) + '%';
            const items = (value, extra) => ts.mons.map((m) => Object.assign({ name: m.name, value: value(m), m }, extra));
            const per = (k) => items((m) => (m.brought ? m[k] / m.brought : 0));
            const rate = (k) => items((m) => m[k] / ts.games);
            const count = (k) => (x) => pct(x.value) + ' (' + x.m[k] + ')';
            const pairs = Object.values(ts.pairs).sort((a, c) => c.games - a.games).slice(0, 5).map((p) => ({ name: p.name, value: p.games / ts.games, p }));
            return h('div', { class: 'sim-stats' }, [h('h4', { text: 'Team statistics' }), h('label', { class: 'sim-field' }, ['Team ', sel]),
                h('p', { class: 'sim-muted', text: ts.games + ' games. Damage is in % of the target\'s max HP (100 = one full health bar), averaged over games the Pokemon was brought. Damage dealt and KOs count move hits only.' }),
                h('div', { class: 'sim-charts' }, [
                    this.chart('Most common lead pairs', pairs, (x) => pct(x.value) + ' \u00b7 won ' + pct(x.p.wins / x.p.games), 1),
                    this.chart('Led the match', rate('led'), count('led'), 1),
                    this.chart('Not taken to the match', rate('benched'), count('benched'), 1),
                    this.chart('Avg damage dealt', per('dealt'), (x) => (x.m.brought ? Math.round(x.value) + '%' : 'never brought')),
                    this.chart('Avg damage taken', per('taken'), (x) => (x.m.brought ? Math.round(x.value) + '%' : 'never brought')),
                    this.chart('Avg KOs', per('kos'), (x) => (x.m.brought ? x.value.toFixed(2) : 'never brought')),
                    this.chart('Win rate when brought', per('wins'), (x) => (x.m.brought ? pct(x.value) : 'never brought'), 1),
                ])]);
        }
        startBatch() {
            const b = this.batch; b.error = '';
            if (!this.ai) { b.error = 'The Heuristic AI is not loaded.'; this.renderBatch(); return; }
            const t = this.teamFor(0);
            if (!t.validation.ok) { b.error = 'Your team is not ready: ' + t.validation.errors.slice(0, 3).join('; '); this.renderBatch(); return; }
            const all = b.opp === 'all' ? this.best : [this.best[+b.opp]].filter(Boolean);
            const legal = all.filter((x) => x.validation && x.validation.ok);
            if (!legal.length) { b.error = 'None of the selected best teams is legal, so there is nothing to play against.'; this.renderBatch(); return; }
            b.skipped = all.length - legal.length; const picked = this.sideAI.map((id) => this.choice(id)); b.label = this.teamLabel(0);
            b.matchup = picked[0].name + ' vs ' + picked[1].name; b.base = this.ai.stats ? Object.assign({}, this.ai.stats) : null;
            b.usesHybrid = picked.some((c) => c.id === 'hybrid' || c.id === 'fast');
            if (b.run) b.run.cancelled = true;
            try { b.run = new VM.BatchRun(this.env, this.data, { team: { name: b.label, slots: t.slots }, opponents: legal, n: b.n, seed: this.seed, tera: this.tera, ai: this.ai, ais: picked.map((c) => c.ai) }); }
            catch (e) { b.error = e.message; this.renderBatch(); return; }
            b.running = true; this.say('Batch simulation started: ' + b.run.total + ' matches.'); this.renderBatch(); this.scheduleBatch();
        }
        scheduleBatch() { const st = this.win.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null); if (st) st.call(this.win, () => this.tickBatch(), 0); }
        /** Plays a slice of the batch; returns true when it is finished or cancelled. */
        stepBatch(budgetMs) {
            const b = this.batch; if (!b.running || !b.run) return true;
            const run = b.run; if (b.waiting === run) return false;
            const r = run.step(budgetMs);
            if (r && typeof r.then === 'function') {
                b.waiting = run;
                r.then(() => { b.waiting = null; if (b.run === run && b.running) { this.endStep(); if (b.running) this.scheduleBatch(); } }, (e) => { b.waiting = null; b.running = false; b.error = e.message; this.renderBatch(); });
                return false;
            }
            return this.endStep();
        }
        endStep() {
            const b = this.batch; if (b.run.finished) { b.running = false; const sm = b.run.summary(); this.say('Batch finished: ' + sm.overall.wins + ' wins, ' + sm.overall.losses + ' losses, ' + sm.overall.ties + ' ties.'); }
            this.renderBatch(); return !b.running;
        }
        tickBatch() { if (!this.stepBatch(250) && !this.batch.waiting) this.scheduleBatch(); }
        cancelBatch() { const b = this.batch; b.running = false; if (b.run) { b.run.total = b.run.done; b.run.cancelled = true; } this.say('Batch cancelled.'); this.renderBatch(); }

        // -------------------------------------------------------------- flow
        viewer() { return this.session && this.session.mode === 'hotseat' ? null : 0; }
        afterChange() {
            const s = this.session; const bt = s.battle;
            const fresh = bt.log.slice(this.lastLogLen).filter((e) => e.kind !== 'rng').map((e) => e.text); this.lastLogLen = bt.log.length;
            if (fresh.length) this.say(fresh.slice(-6).join(' '));
            if (s.ended) { this.screen = 'result'; this.render(); return; }
            this.screen = bt.pending && bt.pending.type === 'preview' ? 'preview' : 'battle'; this.draft = null; this.render();
        }
        submit(side, choice) { const r = this.session.submit(side, choice); if (!r.ok) { this.say(r.error); this.flash = r.error; this.render(); return r; } this.flash = null; this.afterChange(); return r; }

        // -------------------------------------------------------------- team preview (team sheet)
        typeChip(t) { return this.h('span', { class: 'ty type-' + slug(t), title: t, text: String(t).slice(0, 3) }); }
        sheetDetails(m) {
            const h = this.h.bind(this); const e = NATURE[String(m.nature || '').toLowerCase()];
            return h('div', { class: 'sd' }, [
                h('div', { class: 'sd-item', text: m.item || 'No item' }),
                h('div', { class: 'sd-abil', text: m.ability || '' }),
                h('div', { class: 'sd-nat' }, [h('span', { text: m.nature || 'Hardy' }), e ? h('b', { class: 'up', text: ' +' + STAT[e[0]] }) : null, e ? h('b', { class: 'down', text: ' \u2212' + STAT[e[1]] }) : null]),
                h('ul', { class: 'sd-moves' }, m.moves.map((mv) => h('li', { class: 'sd-move mvt-' + slug(mv.rec && mv.rec.type), text: mv.name })))]);
        }
        sheetMon(m, back, hidden) {
            const h = this.h.bind(this);
            return h('div', { class: 'sheet-mon' }, [hidden ? h('div', { class: 'sheet-q', text: '?' }) : this.spriteImg(m.baseRec.Name, { class: 'sheet-sprite', loading: 'lazy' }, null, back),
                h('div', { class: 'sheet-name' }, [h('strong', { text: hidden ? '???' : m.name }), hidden ? null : h('span', { class: 'ty-row' }, m.types.map((t) => this.typeChip(t)))])]);
        }
        viewPreview() {
            const h = this.h.bind(this); const s = this.session; const side = s.humanSides()[0]; const bt = s.battle; const req = bt.getRequest(side); const foe = 1 - side;
            if (this.pass !== side && s.mode === 'hotseat' && side === 1 && !this.passed1) { return h('section', { class: 'sim-card' }, [h('h2', { text: 'Pass the device to ' + bt.sides[1].name }), this.btn('I am ' + bt.sides[1].name + ' - show my team', () => { this.passed1 = true; this.render(); }, { 'data-autofocus': '1' })]); }
            const pick = this.previewPick; const open = this.sheet === 'open';
            const tab = (label, val) => this.h('button', { type: 'button', class: 'sheet-tab' + (this.sheet === val ? ' on' : ''), 'aria-pressed': this.sheet === val ? 'true' : 'false', on: { click: () => { this.sheet = val; this.render(); } } }, label);
            const own = bt.sides[side].team.map((m) => {
                const k = pick.indexOf(m.teamIdx); const on = k >= 0;
                return h('button', { type: 'button', class: 'sim-pick sheet-cell own' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', 'aria-label': m.name + (on ? ', picked' : ''),
                    on: { click: () => { const cur = this.previewPick; if (cur.includes(m.teamIdx)) this.previewPick = cur.filter((x) => x !== m.teamIdx); else if (cur.length < req.bring) this.previewPick = cur.concat([m.teamIdx]); this.render(); } } }, [
                    on ? h('span', { class: 'sim-order', text: k < req.leads ? 'Lead ' + (k + 1) : 'Back ' + (k - req.leads + 1) }) : null, this.sheetDetails(m), this.sheetMon(m, true, false)]);
            });
            const foes = bt.sides[foe].team.map((m) => h('div', { class: 'sheet-cell foe' }, [this.sheetMon(m, false, this.hideFoe),
                open && !this.hideFoe ? this.sheetDetails(m) : h('div', { class: 'sheet-hidden', 'aria-label': 'Hidden until revealed', text: 'Hidden' })]));
            const hideBox = h('input', { type: 'checkbox', checked: this.hideFoe, 'aria-label': 'Hide opponent team' }); hideBox.addEventListener('change', () => { this.hideFoe = hideBox.checked; this.render(); });
            return h('section', { class: 'sheet' }, [
                h('div', { class: 'sheet-tabs', role: 'group', 'aria-label': 'Team sheet mode' }, [tab('Open team sheet', 'open'), tab('Closed team sheet', 'closed')]),
                h('h2', { class: 'sr-only', text: 'Team preview: ' + bt.sides[side].name }),
                h('div', { class: 'sheet-cols' }, [
                    h('div', { class: 'sheet-side' }, [h('div', { class: 'sheet-head' }, [h('span', { class: 'sheet-tag you', text: bt.sides[side].name.toUpperCase() }), h('span', { class: 'sheet-team', text: this.teamNames[side] })]), h('div', { class: 'sheet-grid' }, own)]),
                    h('div', { class: 'sheet-vs', 'aria-hidden': 'true', text: 'VS' }),
                    h('div', { class: 'sheet-side' }, [h('div', { class: 'sheet-head' }, [h('span', { class: 'sheet-tag foe', text: bt.sides[foe].name.toUpperCase() }), h('span', { class: 'sheet-team', text: this.teamNames[foe] }), h('label', { class: 'sim-check sheet-hide' }, [hideBox, ' Hide'])]), h('div', { class: 'sheet-grid' }, foes)])]),
                h('p', { class: 'sheet-help', text: 'Choose ' + req.bring + ' Pokemon. The first ' + req.leads + ' you pick are your leads.' }),
                h('div', { class: 'sim-actions' }, [this.btn('Confirm ' + pick.length + ' / ' + req.bring, () => { const order = this.previewPick.slice(); this.previewPick = []; this.submit(side, order); }, { class: 'sim-btn primary', disabled: pick.length !== req.bring, 'data-autofocus': '1' }), this.btn('Back to setup', () => this.go('setup'))])]);
        }

        // -------------------------------------------------------------- battle
        monCard(m, own) {
            const h = this.h.bind(this); if (!m) return h('div', { class: 'sim-mon empty', text: 'empty' });
            const hpClass = m.hpPct > 50 ? 'hp-ok' : m.hpPct > 20 ? 'hp-mid' : 'hp-low';
            return h('div', { class: 'sim-mon' + (m.fainted ? ' fainted' : ''), 'data-uid': m.uid, role: 'group', 'aria-label': m.name + ', ' + m.hpPct + ' percent HP' }, [
                this.spriteImg(m.spriteName, { alt: m.name }, null, own),
                h('div', { class: 'sim-mon-info' }, [
                    h('div', {}, [h('strong', { text: m.name }), m.mega ? h('span', { class: 'sim-tag', text: 'Mega' }) : null, m.terastallized ? h('span', { class: 'sim-tag', text: 'Tera ' + m.teraType }) : null, m.status ? h('span', { class: 'sim-status s-' + m.status, text: STATUS[m.status] }) : null]),
                    h('div', {}, m.types.map((t) => h('span', { class: 'sim-type type-' + slug(t), text: t }))),
                    h('div', { class: 'sim-hp', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(m.hpPct) }, h('div', { class: 'sim-hp-fill ' + hpClass, style: 'width:' + m.hpPct + '%' })),
                    h('div', { class: 'sim-muted', text: m.hp !== undefined ? m.hp + ' / ' + m.maxHp + ' HP (' + m.hpPct + '%)' : m.hpPct + '% HP' }),
                    Object.keys(m.boosts).length ? h('div', {}, Object.keys(m.boosts).map((k) => h('span', { class: 'sim-chip ' + (m.boosts[k] > 0 ? 'up' : 'down'), text: STAT[k] + (m.boosts[k] > 0 ? '+' : '') + m.boosts[k] }))) : null,
                    h('div', { class: 'sim-muted', text: 'Ability: ' + (m.ability || '???') + '  Item: ' + (m.item || '???') }),
                    m.volatiles.length ? h('div', { class: 'sim-muted', text: m.volatiles.join(', ') }) : null])]);
        }

        /** One Pokemon on the field: name plate (HP bar, tags) above its sprite. Own side shows the back sprite, the foe the front sprite. */
        fieldUnit(m, isOwn) {
            const h = this.h.bind(this); if (!m) return h('div', { class: 'bt-unit empty' });
            const hpClass = m.hpPct > 50 ? 'hp-ok' : m.hpPct > 20 ? 'hp-mid' : 'hp-low';
            const hpText = m.hp !== undefined ? m.hp + '/' + m.maxHp : Math.round(m.hpPct) + '%';
            const tags = Object.keys(m.boosts).map((k) => h('span', { class: 'bt-tag ' + (m.boosts[k] > 0 ? 'up' : 'down'), text: STAT[k] + ' ' + (m.boosts[k] > 0 ? '+' : '\u2212') + Math.abs(m.boosts[k]) }))
                .concat(m.volatiles.map((v) => h('span', { class: 'bt-tag', text: v })));
            const sub = (m.item || m.ability) ? h('div', { class: 'bt-sub', text: [m.item, m.ability && !isOwn ? m.ability : null].filter(Boolean).join(' \u00b7 ') || m.ability }) : null;
            return h('div', { class: 'bt-unit ' + (isOwn ? 'own' : 'foe') + (m.fainted ? ' fainted' : ''), 'data-uid': m.uid, role: 'group', 'aria-label': m.name + ', ' + m.hpPct + ' percent HP' }, [
                h('div', { class: 'bt-plate' }, [
                    h('div', { class: 'bt-plate-head' }, [h('strong', { class: 'bt-name', text: m.name }), m.mega ? h('span', { class: 'sim-tag', text: 'Mega' }) : null, m.terastallized ? h('span', { class: 'sim-tag', text: 'Tera ' + m.teraType }) : null, m.status ? h('span', { class: 'sim-status s-' + m.status, text: STATUS[m.status] }) : null, h('span', { class: 'ty-row' }, m.types.map((t) => this.typeChip(t)))]),
                    h('div', { class: 'bt-hp', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(m.hpPct) }, [h('div', { class: 'bt-hp-fill ' + hpClass, style: 'width:' + m.hpPct + '%' }), h('span', { class: 'bt-hp-text', text: hpText })]),
                    sub]),
                tags.length ? h('div', { class: 'bt-tags' }, tags) : null,
                h('div', { class: 'bt-stage' }, [this.spriteImg(m.spriteName, { alt: m.name, class: 'bt-sprite' }, null, isOwn), h('span', { class: 'bt-shadow' })])]);
        }
        /** The battle field for a view model: foes on top, own Pokemon (back sprites) at the bottom, weather overlay, team status. */
        arena(v, own) {
            const h = this.h.bind(this); const foe = 1 - own;
            const w = v.badges.field.find((b) => b.kind === 'weather');
            const ownAll = v.sides[own].active.concat(v.sides[own].bench).filter(Boolean);
            const foeBench = v.sides[foe].bench.filter(Boolean);
            return h('div', { class: 'bt-field' + (w ? ' w-' + weatherKind(w.text) : '') }, [
                w ? h('div', { class: 'bt-weather', title: w.text, text: w.text }) : null,
                h('div', { class: 'bt-foebench', 'aria-label': 'Opponent reserves' }, foeBench.map((m) => h('div', { class: 'bt-mini' + (m.fainted ? ' ko' : ' q'), title: m.fainted ? m.name + ' (fainted)' : 'Not revealed' }, m.fainted ? this.spriteImg(m.spriteName, { class: 'bt-mini-img', alt: m.name }, null, false) : '?'))),
                h('div', { class: 'bt-row foe' }, v.sides[foe].active.map((m) => this.fieldUnit(m, false))),
                h('div', { class: 'bt-row own' }, v.sides[own].active.map((m) => this.fieldUnit(m, true))),
                h('div', { class: 'bt-team', 'aria-label': 'Your team' }, ownAll.map((m) => h('div', { class: 'bt-mini' + (m.fainted ? ' ko' : ''), title: m.name }, [this.spriteImg(m.spriteName, { class: 'bt-mini-img', alt: m.name }, null, false), h('span', { text: Math.round(m.hpPct) + '%' })])))]);
        }
        notes(v) {
            const h = this.h.bind(this); const items = v.badges.field.map((b) => ({ side: '', text: b.text, kind: b.kind }));
            v.sides.forEach((sd, i) => v.badges.sides[i].forEach((b) => items.push({ side: sd.name + ': ', text: b, kind: 'side' })));
            return items.length ? h('div', { class: 'bt-notes', 'aria-label': 'Field conditions' }, items.map((x) => h('span', { class: 'sim-chip field-' + x.kind, text: x.side + x.text }))) : null;
        }
        viewBattle() {
            const h = this.h.bind(this); const s = this.session; const bt = s.battle; const viewer = this.viewer(); const v = VM.battleView(bt, viewer);
            const hum = s.humanSides(); const own = hum.length ? hum[0] : 0;
            const top = h('div', { class: 'bt-bar' }, [this.btn('\u2039 Forfeit', () => this.go('setup'), { class: 'sim-btn bt-forfeit' }), h('strong', { class: 'bt-turn', text: 'Turn ' + v.turn }), h('span', { class: 'sim-muted', text: 'Seed ' + v.seed }),
                h('span', { class: 'sim-spacer' }), (() => { const c = h('input', { type: 'checkbox', checked: this.showPreview, 'aria-label': 'Damage preview' }); c.addEventListener('change', () => { this.showPreview = c.checked; this.render(); }); return h('label', { class: 'sim-check' }, [c, ' Damage preview']); })(),
                this.btn('Export log', () => this.download('battle-log.txt', s.exportLog(true))), this.btn('Export replay', () => this.download('battle-replay.json', JSON.stringify(s.exportReplay()), 'application/json'))]);
            let panel;
            if (!hum.length) panel = h('p', { text: 'Waiting\u2026' });
            else if (s.mode === 'hotseat' && this.pass !== hum[0] && hum[0] === 1 && bt.pending.type !== 'preview') panel = h('div', {}, [h('h3', { text: 'Pass the device to ' + bt.sides[1].name }), this.btn('I am ' + bt.sides[1].name, () => { this.pass = 1; this.render(); }, { 'data-autofocus': '1' })]);
            else panel = this.viewChoice(hum[0]);
            if (this.pass !== null && hum[0] === 0) this.pass = null;
            return h('div', { class: 'sim-screen sim-bt' }, [top, h('div', { class: 'bt-grid' }, [
                h('div', { class: 'bt-main' }, [this.arena(v, own), h('section', { class: 'sim-panel bt-panel', 'aria-label': 'Your choices' }, panel)]),
                h('aside', { class: 'bt-side', 'aria-label': 'Battle log and field' }, [this.notes(v), this.viewLog(bt)])])]);
        }

        viewChoice(side) {
            const h = this.h.bind(this); const bt = this.session.battle; const req = bt.getRequest(side);
            if (!req) return h('p', { text: 'Waiting\u2026' });
            const d = this.draft && this.draft.side === side ? this.draft : (this.draft = { side, slots: [null, null], pendingTarget: null, mega: null, tera: null });
            const flash = this.flash ? h('p', { class: 'sim-error', role: 'alert', text: this.flash }) : null;
            const benchSprite = (b) => { const t = bt.sides[side].team[b.teamIdx]; return t ? this.spriteImg(t.baseRec.Name, { class: 'bt-bench-img', alt: '' }, null, false) : null; };
            if (req.type === 'switch') {
                const rows = req.slots.map((slot, k) => h('fieldset', { class: 'sim-slot' }, [h('legend', { text: 'Send in a Pokemon for slot ' + (slot + 1) }), h('div', { class: 'sim-row-btns' }, req.bench.map((b) => {
                    const short = req.count < req.slots.length; // fewer Pokemon left than empty slots: picking one moves it, nothing is locked
                    const used = !short && d.slots.some((x, j) => j !== k && x && x.teamIdx === b.teamIdx);
                    return this.h('button', { type: 'button', class: 'sim-btn bench-btn' + (d.slots[k] && d.slots[k].teamIdx === b.teamIdx ? ' sel' : ''), disabled: used, 'aria-pressed': d.slots[k] && d.slots[k].teamIdx === b.teamIdx ? 'true' : 'false', on: { click: () => { if (short) d.slots = [null, null]; d.slots[k] = { teamIdx: b.teamIdx }; this.render(); } } }, [benchSprite(b), h('span', { text: b.name + ' (' + b.hp + '/' + b.maxHp + ')' })]);
                }))]));
                const ready = req.slots.filter((_, k) => d.slots[k]).length === req.count;
                return h('div', {}, [h('h3', { text: bt.sides[side].name + ': choose replacements' }), flash, req.count < req.slots.length ? h('p', { class: 'sim-muted', text: 'Only one Pokemon left: choose which slot it goes into.' }) : null, rows, this.btn('Confirm', () => this.submit(side, req.slots.map((_, k) => (d.slots[k] ? d.slots[k].teamIdx : null))), { class: 'sim-btn primary confirm-btn', disabled: !ready, 'data-autofocus': '1' })]);
            }
            const previews = this.showPreview ? req.active.map((a, slot) => (a ? VM.movePreviews(bt, bt.sides[side].active[slot]) : null)) : [];
            const n = req.active.filter(Boolean).length;
            const slotsUi = req.active.map((a, slot) => {
                if (!a) return null; const dec = d.slots[slot];
                const head = h('legend', { class: 'ch-q' }, [h('span', { text: 'What does ' }), h('strong', { text: a.name }), h('span', { text: ' do?' }), a.trapped ? h('span', { class: 'sim-tag', text: 'trapped' }) : null]);
                if (a.forced) return h('fieldset', { class: 'sim-slot' }, [head, this.btn('Continue with ' + (a.forced.move || 'locked move'), () => { d.slots[slot] = { kind: 'forced' }; this.render(); }, { class: 'sim-btn move-btn' + (dec ? ' sel' : '') })]);
                const moves = a.moves.map((m) => {
                    const sel = dec && dec.kind === 'move' && dec.moveIndex === m.index;
                    const pv = previews[slot] ? previews[slot][m.index] : null;
                    const pvText = pv && pv.targets.length ? pv.targets.map((t) => (t.preview ? (t.preview.immune ? 'no effect' : t.preview.fixed ? 'fixed damage' : t.preview.minPct + '-' + t.preview.maxPct + '%' + (t.preview.koChance > 0 ? ' (KO ' + Math.round(t.preview.koChance * 100) + '%)' : '')) : '')).filter(Boolean).join(' | ') : '';
                    return this.h('button', { type: 'button', class: 'sim-btn move-btn mvt-' + slug(m.type) + (sel ? ' sel' : ''), disabled: !!m.disabledReason, 'aria-pressed': sel ? 'true' : 'false', title: m.disabledReason || '', on: { click: () => this.pickMove(d, slot, a, m) } }, [
                        h('strong', { class: 'mv-name', text: m.name }), h('span', { class: 'mv-meta' }, [h('span', { text: m.type + ' \u00b7 ' + m.category + (m.power ? ' \u00b7 ' + m.power : '') }), h('span', { class: 'mv-pp', text: m.pp + '/' + m.maxPp + ' PP' })]),
                        m.disabledReason ? h('span', { class: 'sim-why', text: m.disabledReason }) : null, pvText ? h('span', { class: 'sim-pv', text: pvText }) : null]);
                });
                if (a.struggle) moves.push(this.btn('Struggle', () => { d.slots[slot] = { kind: 'move', moveIndex: -1, target: null, mega: false, tera: false }; this.render(); }, { class: 'sim-btn move-btn' }));
                const targets = d.pendingTarget && d.pendingTarget.slot === slot ? h('div', { class: 'sim-row-btns ch-targets', role: 'group', 'aria-label': 'Choose a target' }, [h('span', { class: 'sim-muted', text: 'Target:' })].concat(d.pendingTarget.move.targets.map((t) => {
                    const m = bt.sides[t.side].active[t.slot]; const lbl = (t.side === side ? 'Ally ' : 'Foe ') + (m ? m.name : 'slot ' + (t.slot + 1));
                    return this.btn(lbl, () => { d.slots[slot] = { kind: 'move', moveIndex: d.pendingTarget.move.index, target: { side: t.side, slot: t.slot }, mega: !!(d.mega === slot), tera: !!(d.tera === slot) }; d.pendingTarget = null; this.render(); }, { class: 'sim-btn target-btn', 'data-autofocus': '1' });
                }))) : null;
                const mkBig = (label, sub, on, set) => this.h('button', { type: 'button', class: 'sim-btn big-toggle' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', on: { click: () => set(!on) } }, [h('b', { text: label }), h('span', { text: sub })]);
                const toggles = (a.canMega || a.canTera) ? h('div', { class: 'ch-toggles' }, [
                    a.canMega ? mkBig('MEGA', a.megaForme, d.mega === slot, (on) => { d.mega = on ? slot : null; if (dec && dec.kind === 'move') dec.mega = on; this.render(); }) : null,
                    a.canTera ? mkBig('TERA', 'Terastallize', d.tera === slot, (on) => { d.tera = on ? slot : null; if (dec && dec.kind === 'move') dec.tera = on; this.render(); }) : null]) : null;
                const sw = req.bench.map((b) => {
                    const chosen = dec && dec.kind === 'switch' && dec.teamIdx === b.teamIdx; const used = d.slots.some((x, j) => j !== slot && x && x.kind === 'switch' && x.teamIdx === b.teamIdx);
                    return this.h('button', { type: 'button', class: 'sim-btn bench-btn' + (chosen ? ' sel' : ''), disabled: !a.canSwitch || used || b.hp <= 0, 'aria-pressed': chosen ? 'true' : 'false', title: a.canSwitch ? '' : 'Cannot switch', 'aria-label': 'Switch to ' + b.name + ' (' + b.hp + '/' + b.maxHp + ')',
                        on: { click: () => { d.slots[slot] = { kind: 'switch', teamIdx: b.teamIdx }; d.pendingTarget = null; this.render(); } } }, [benchSprite(b), h('span', { class: 'bench-txt' }, [h('strong', { text: b.name }), h('small', { text: 'Switch \u00b7 ' + b.hp + '/' + b.maxHp })])]);
                });
                const status = h('p', { class: 'sim-muted ch-status', text: dec ? 'Selected: ' + this.describe(a, dec, bt, side) : 'Choose a move or a switch.' });
                return h('fieldset', { class: 'sim-slot' }, [head, h('div', { class: 'ch-grid' }, [h('div', { class: 'sim-moves' }, moves), h('div', { class: 'ch-side' }, [sw, toggles])]), targets, status]);
            });
            const ready = req.active.every((a, slot) => !a || d.slots[slot]);
            return h('div', {}, [flash, h('div', { class: 'ch-slots n' + n }, slotsUi), h('div', { class: 'sim-actions' }, [
                this.btn('Confirm turn', () => { const c = req.active.map((a, slot) => (a ? d.slots[slot] : null)); this.submit(side, c); }, { class: 'sim-btn primary confirm-btn', disabled: !ready }),
                this.btn('Clear choices', () => { this.draft = null; this.render(); })])]);
        }
        mkToggle(label, on, set) { const c = this.h('input', { type: 'checkbox', checked: on }); c.addEventListener('change', () => set(c.checked)); return this.h('label', { class: 'sim-check' }, [c, ' ' + label]); }
        pickMove(d, slot, a, m) {
            if (m.needsTarget && m.targets.length > 1) { d.pendingTarget = { slot, move: m }; d.slots[slot] = null; this.render(); return; }
            d.slots[slot] = { kind: 'move', moveIndex: m.index, target: m.needsTarget && m.targets.length ? m.targets[0] : null, mega: d.mega === slot, tera: d.tera === slot }; d.pendingTarget = null; this.render();
        }
        describe(a, dec, bt, side) {
            if (dec.kind === 'forced') return 'locked move';
            if (dec.kind === 'switch') return 'switch to ' + bt.sides[side].team[dec.teamIdx].name;
            const mv = dec.moveIndex === -1 ? 'Struggle' : a.moves[dec.moveIndex].name; const t = dec.target ? bt.sides[dec.target.side].active[dec.target.slot] : null;
            return mv + (t ? ' -> ' + t.name : '') + (dec.mega ? ' + Mega' : '') + (dec.tera ? ' + Tera' : '');
        }
        /** Battle log: the newest turn is always at the bottom of a scroll box that stays on screen (sticky sidebar). */
        viewLog(bt) {
            const h = this.h.bind(this); const turns = VM.logByTurn(bt, false); const shown = this.logLimit ? turns.slice(-this.logLimit) : turns;
            return h('section', { class: 'sim-log bt-log', 'aria-label': 'Battle log' }, [h('div', { class: 'bt-log-head' }, [h('h3', { text: 'Battle log' }), turns.length > shown.length ? this.btn('Show all turns', () => { this.logLimit = 0; this.render(); }, { class: 'sim-btn small' }) : (this.logLimit === 0 && turns.length > 3 ? this.btn('Latest turns only', () => { this.logLimit = 3; this.render(); }, { class: 'sim-btn small' }) : null)]),
                h('div', { class: 'sim-log-body', role: 'log', 'data-log': '1', tabindex: '0' }, shown.map((g, i) => h('div', { class: 'sim-turn' + (i === shown.length - 1 ? ' latest' : '') }, [h('h4', { text: g.turn ? 'Turn ' + g.turn : 'Start' }), h('ul', {}, g.lines.map((l) => h('li', { class: 'log-' + l.kind, text: l.text })))])))]);
        }

        // -------------------------------------------------------------- result / replay
        viewResult() {
            const h = this.h.bind(this); const s = this.session; const b = s.battle;
            const text = b.winner === 'tie' ? 'The battle ended in a tie.' : b.sides[b.winner].name + ' won!';
            return h('div', { class: 'sim-screen' }, [h('section', { class: 'sim-card' }, [h('h2', { text: text, 'data-autofocus': '1', tabindex: '-1' }), h('p', { text: 'Turns: ' + b.turn + '. Seed: ' + b.seed + '.' }),
                b.unimplemented.length ? h('details', {}, [h('summary', { text: b.unimplemented.length + ' effects used in this battle are not implemented yet' }), h('ul', {}, b.unimplemented.map((u) => h('li', { text: u.kind + ': ' + u.name })))]) : null,
                h('div', { class: 'sim-actions' }, [this.btn('Rematch (same teams, same seed)', () => this.start(), { class: 'sim-btn primary' }), this.btn('New seed rematch', () => { this.seed = VM.randomSeed(); this.start(); }), this.btn('Export log', () => this.download('battle-log.txt', s.exportLog(true))),
                    this.btn('Export replay', () => this.download('battle-replay.json', JSON.stringify(s.exportReplay()), 'application/json')), this.btn('Watch replay', () => this.loadReplay(JSON.stringify(s.exportReplay()))), this.btn('Back to setup', () => this.go('setup'))])]), this.viewLog(b)]);
        }
        loadReplay(text) { const json = JSON.parse(text); this.replayer = new VM.ReplayPlayer(this.env, this.data, json); this.logLimit = 0; this.go('replay'); }
        viewReplay() {
            const h = this.h.bind(this); const r = this.replayer; const bt = r.battle; const v = VM.battleView(bt, null);
            return h('div', { class: 'sim-screen sim-bt' }, [h('div', { class: 'bt-bar' }, [h('strong', { class: 'bt-turn', text: 'Replay: turn ' + bt.turn + (r.atEnd ? ' (end)' : '') }), h('span', { class: 'sim-muted', text: 'Seed ' + r.replay.seed })]),
                h('div', { class: 'bt-grid' }, [h('div', { class: 'bt-main' }, [this.arena(v, 0), h('div', { class: 'sim-actions' }, [this.btn('To start', () => { r.toTurn(0); this.render(); }), this.btn('Previous turn', () => { r.toTurn(Math.max(0, bt.turn - 1)); this.render(); }, { disabled: bt.turn <= 0 }),
                    this.btn('Next turn', () => { r.stepTurn(); this.render(); }, { disabled: r.atEnd, class: 'sim-btn primary', 'data-autofocus': '1' }), this.btn('To end', () => { r.finish(); this.render(); }, { disabled: r.atEnd }), this.btn('Back to setup', () => this.go('setup'))])]),
                    h('aside', { class: 'bt-side', 'aria-label': 'Battle log' }, [this.notes(v), this.viewLog(r.battle)])])]);
        }
    }
    function require_validate(app, slots) { return require_team().validateTeam(app.data, slots); }
    function require_team() { return (typeof module === 'object' && module.exports) ? require('../team.js') : (typeof Sim !== 'undefined' ? Sim.Team : globalThis.Sim.Team); }
    return App;
});
