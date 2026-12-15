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

    class App {
        constructor(o) {
            this.doc = o.doc; this.root = o.root; this.env = o.env; this.data = o.data; this.library = o.library || []; this.download = o.download || function () {};
            this.announceEl = o.announce || null; this.ai = o.ai || null; this.reduced = !!o.reducedMotion; this.win = o.win || (typeof window !== 'undefined' ? window : {});
            this.screen = 'setup'; this.seed = VM.randomSeed(); this.mode = 'random'; this.tera = false; this.errors = []; this.session = null; this.replayer = null;
            this.draft = null; this.showPreview = false; this.pass = null; this.logLimit = 6; this.previewPick = []; this.lastLogLen = 0;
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
            if (MS && MS.spriteUrl) { try { return MS.spriteUrl(name, { item: item || '' }); } catch (e) { /* fall through */ } }
            const D = this.win.DexShared;
            if (D) { for (const k of ['getSpriteUrl', 'spriteUrl', 'getSprite']) { if (typeof D[k] === 'function') { try { const u = D[k](name); if (typeof u === 'string' && u) return u; } catch (e) { /* fall through */ } } } }
            return 'https://play.pokemonshowdown.com/sprites/gen5' + (back ? '-back' : '') + '/' + slug(name).replace('-mega-', '-mega').replace(/-/g, '') + '.png';
        }
        /** <img> for a Pokemon: src from spriteUrl() plus an error handler that walks the fallback chain. */
        spriteImg(name, attrs, item, back) {
            const img = this.h('img', Object.assign({ src: this.spriteUrl(name, back, item), alt: '', class: 'sim-sprite' }, attrs || {}));
            const MS = this.win.MegaSprites;
            if (MS && MS.spriteError && img.addEventListener) img.addEventListener('error', () => MS.spriteError(img, name, { item: item || '' }));
            return img;
        }

        // -------------------------------------------------------------- render dispatch
        render() {
            this.root.textContent = '';
            const view = this.screen === 'setup' ? this.viewSetup() : this.screen === 'preview' ? this.viewPreview() : this.screen === 'battle' ? this.viewBattle()
                : this.screen === 'result' ? this.viewResult() : this.viewReplay();
            this.root.appendChild(view);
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
                        h('option', { value: 'random', text: 'Random legal-move bot' }), h('option', { value: 'ai', text: this.ai ? 'Heuristic AI' : 'Heuristic AI (coming in the next update)', disabled: !this.ai }), h('option', { value: 'hotseat', text: 'Hot-seat (you control both sides)' })]);
                    sel.value = this.mode; sel.addEventListener('change', () => { this.mode = sel.value; this.render(); }); return sel;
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
                h('div', { class: 'sim-actions' }, [this.btn('Start battle', () => this.start(), { class: 'sim-btn primary', 'data-autofocus': '1' })])]), replay]);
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
            const setup = { seed: this.seed, mode: this.mode, rules: { tera: this.tera }, teams: [{ name: 'You', slots: teams[0].slots }, { name: this.mode === 'hotseat' ? 'Player 2' : 'Opponent', slots: teams[1].slots }] };
            if (this.mode === 'hotseat') setup.teams[0].name = 'Player 1';
            this.session = new VM.Session(this.env, this.data, setup, { ai: this.ai }); this.draft = null; this.previewPick = []; this.pass = null; this.passed1 = false; this.lastLogLen = 0; this.flash = null;
            this.afterChange();
        }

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

        // -------------------------------------------------------------- team preview
        viewPreview() {
            const h = this.h.bind(this); const s = this.session; const side = s.humanSides()[0]; const bt = s.battle; const req = bt.getRequest(side);
            if (this.pass !== side && s.mode === 'hotseat' && side === 1 && !this.passed1) { return h('section', { class: 'sim-card' }, [h('h2', { text: 'Pass the device to ' + bt.sides[1].name }), this.btn('I am ' + bt.sides[1].name + ' - show my team', () => { this.passed1 = true; this.render(); }, { 'data-autofocus': '1' })]); }
            const pick = this.previewPick;
            const cards = req.team.map((m) => {
                const k = pick.indexOf(m.teamIdx); const on = k >= 0;
                return h('button', { type: 'button', class: 'sim-pick' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false', on: { click: () => { const cur = this.previewPick; if (cur.includes(m.teamIdx)) this.previewPick = cur.filter((x) => x !== m.teamIdx); else if (cur.length < req.bring) this.previewPick = cur.concat([m.teamIdx]); this.render(); } } }, [
                    on ? h('span', { class: 'sim-order', text: k < req.leads ? 'Lead ' + (k + 1) : 'Back ' + (k - req.leads + 1) }) : null,
                    this.spriteImg(m.species, { loading: 'lazy' }, m.item), h('strong', { text: m.name }), h('span', { class: 'sim-muted', text: (m.item || 'no item') + ' / ' + m.ability }), h('span', {}, m.types.map((t) => h('span', { class: 'sim-type type-' + slug(t), text: t })))]);
            });
            return h('section', { class: 'sim-card' }, [h('h2', { text: 'Team preview: ' + bt.sides[side].name }), h('p', { text: 'Choose ' + req.bring + ' Pokemon. The first ' + req.leads + ' you pick are your leads.' }), h('div', { class: 'sim-picks' }, cards),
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
        viewBattle() {
            const h = this.h.bind(this); const s = this.session; const bt = s.battle; const viewer = this.viewer(); const v = VM.battleView(bt, viewer);
            const sideBlock = (i, own) => h('div', { class: 'sim-side ' + (own ? 'own' : 'foe') }, [h('h3', { text: v.sides[i].name + (v.sides[i].megaUsed ? ' (Mega used)' : '') }), h('div', { class: 'sim-actives' }, v.sides[i].active.map((m) => this.monCard(m, own))),
                v.badges.sides[i].length ? h('div', { class: 'sim-badges' }, v.badges.sides[i].map((b) => h('span', { class: 'sim-chip', text: b }))) : null,
                h('div', { class: 'sim-muted', text: 'Bench: ' + (v.sides[i].bench.map((m) => m.name + (m.fainted ? ' (fainted)' : '')).join(', ') || 'none') })]);
            const top = h('div', { class: 'sim-top' }, [h('strong', { text: 'Turn ' + v.turn }), ' ', h('span', { class: 'sim-muted', text: 'Seed ' + v.seed }), ' ', v.badges.field.map((b) => h('span', { class: 'sim-chip field-' + b.kind, text: b.text })),
                h('span', { class: 'sim-spacer' }), (() => { const c = h('input', { type: 'checkbox', checked: this.showPreview, 'aria-label': 'Damage preview' }); c.addEventListener('change', () => { this.showPreview = c.checked; this.render(); }); return h('label', { class: 'sim-check' }, [c, ' Damage preview']); })(),
                this.btn('Export log', () => this.download('battle-log.txt', s.exportLog(true))), this.btn('Export replay', () => this.download('battle-replay.json', JSON.stringify(s.exportReplay()), 'application/json')), this.btn('Concede', () => this.go('setup'))]);
            const arena = h('div', { class: 'sim-arena' }, [sideBlock(1, false), sideBlock(0, true)]);
            const hum = s.humanSides(); let panel;
            if (!hum.length) panel = h('p', { text: 'Waiting…' });
            else if (s.mode === 'hotseat' && this.pass !== hum[0] && hum[0] === 1 && bt.pending.type !== 'preview') panel = h('div', {}, [h('h3', { text: 'Pass the device to ' + bt.sides[1].name }), this.btn('I am ' + bt.sides[1].name, () => { this.pass = 1; this.render(); }, { 'data-autofocus': '1' })]);
            else panel = this.viewChoice(hum[0]);
            if (this.pass !== null && hum[0] === 0) this.pass = null;
            return h('div', { class: 'sim-screen' }, [top, arena, h('section', { class: 'sim-card sim-panel', 'aria-label': 'Your choices' }, panel), this.viewLog(bt)]);
        }

        viewChoice(side) {
            const h = this.h.bind(this); const bt = this.session.battle; const req = bt.getRequest(side);
            if (!req) return h('p', { text: 'Waiting…' });
            const d = this.draft && this.draft.side === side ? this.draft : (this.draft = { side, slots: [null, null], pendingTarget: null, mega: null, tera: null });
            const flash = this.flash ? h('p', { class: 'sim-error', role: 'alert', text: this.flash }) : null;
            if (req.type === 'switch') {
                const rows = req.slots.map((slot, k) => h('fieldset', { class: 'sim-slot' }, [h('legend', { text: 'Send in a Pokemon for slot ' + (slot + 1) }), h('div', { class: 'sim-row-btns' }, req.bench.map((b) => {
                    const used = d.slots.some((x, j) => j !== k && x && x.teamIdx === b.teamIdx);
                    return this.btn(b.name + ' (' + b.hp + '/' + b.maxHp + ')', () => { d.slots[k] = { teamIdx: b.teamIdx }; this.render(); }, { class: 'sim-btn bench-btn' + (d.slots[k] && d.slots[k].teamIdx === b.teamIdx ? ' sel' : ''), disabled: used, 'aria-pressed': d.slots[k] && d.slots[k].teamIdx === b.teamIdx ? 'true' : 'false' });
                }))]));
                const ready = req.slots.every((_, k) => d.slots[k] || k >= req.count);
                return h('div', {}, [h('h3', { text: bt.sides[side].name + ': choose replacements' }), flash, rows, this.btn('Confirm', () => this.submit(side, req.slots.map((_, k) => (d.slots[k] ? d.slots[k].teamIdx : null))), { class: 'sim-btn primary confirm-btn', disabled: !ready, 'data-autofocus': '1' })]);
            }
            const previews = this.showPreview ? req.active.map((a, slot) => (a ? VM.movePreviews(bt, bt.sides[side].active[slot]) : null)) : [];
            const slotsUi = req.active.map((a, slot) => {
                if (!a) return null; const dec = d.slots[slot];
                const head = h('legend', { text: a.name + ' (' + a.hp + '/' + a.maxHp + ' HP)' + (a.trapped ? ' - trapped' : '') });
                if (a.forced) return h('fieldset', { class: 'sim-slot' }, [head, this.btn('Continue with ' + (a.forced.move || 'locked move'), () => { d.slots[slot] = { kind: 'forced' }; this.render(); }, { class: 'sim-btn move-btn' + (dec ? ' sel' : '') })]);
                const moves = a.moves.map((m) => {
                    const sel = dec && dec.kind === 'move' && dec.moveIndex === m.index;
                    const pv = previews[slot] ? previews[slot][m.index] : null;
                    const pvText = pv && pv.targets.length ? pv.targets.map((t) => (t.preview ? (t.preview.immune ? 'no effect' : t.preview.fixed ? 'fixed damage' : t.preview.minPct + '-' + t.preview.maxPct + '%' + (t.preview.koChance > 0 ? ' (KO ' + Math.round(t.preview.koChance * 100) + '%)' : '')) : '')).filter(Boolean).join(' | ') : '';
                    return this.h('button', { type: 'button', class: 'sim-btn move-btn' + (sel ? ' sel' : ''), disabled: !!m.disabledReason, 'aria-pressed': sel ? 'true' : 'false', title: m.disabledReason || '', on: { click: () => this.pickMove(d, slot, a, m) } }, [
                        h('span', { class: 'sim-type type-' + slug(m.type), text: m.type }), ' ', h('strong', { text: m.name }), h('span', { class: 'sim-muted', text: ' ' + m.category + (m.power ? ' ' + m.power + ' BP' : '') + (m.accuracy ? ' ' + m.accuracy + '%' : ' --') + '  PP ' + m.pp + '/' + m.maxPp }),
                        m.disabledReason ? h('span', { class: 'sim-why', text: m.disabledReason }) : null, pvText ? h('span', { class: 'sim-pv', text: pvText }) : null]);
                });
                if (a.struggle) moves.push(this.btn('Struggle', () => { d.slots[slot] = { kind: 'move', moveIndex: -1, target: null, mega: false, tera: false }; this.render(); }, { class: 'sim-btn move-btn' }));
                const targets = d.pendingTarget && d.pendingTarget.slot === slot ? h('div', { class: 'sim-row-btns', role: 'group', 'aria-label': 'Choose a target' }, d.pendingTarget.move.targets.map((t) => {
                    const m = bt.sides[t.side].active[t.slot]; const lbl = (t.side === side ? 'Ally ' : 'Foe ') + (m ? m.name : 'slot ' + (t.slot + 1));
                    return this.btn(lbl, () => { d.slots[slot] = { kind: 'move', moveIndex: d.pendingTarget.move.index, target: { side: t.side, slot: t.slot }, mega: !!(d.mega === slot), tera: !!(d.tera === slot) }; d.pendingTarget = null; this.render(); }, { class: 'sim-btn target-btn', 'data-autofocus': '1' });
                })) : null;
                const toggles = h('div', { class: 'sim-row-btns' }, [
                    a.canMega ? this.mkToggle('Mega Evolve (' + a.megaForme + ')', d.mega === slot, (on) => { d.mega = on ? slot : null; if (dec && dec.kind === 'move') dec.mega = on; this.render(); }) : null,
                    a.canTera ? this.mkToggle('Terastallize', d.tera === slot, (on) => { d.tera = on ? slot : null; if (dec && dec.kind === 'move') dec.tera = on; this.render(); }) : null]);
                const sw = h('div', { class: 'sim-row-btns', role: 'group', 'aria-label': 'Switch ' + a.name }, req.bench.map((b) => {
                    const chosen = dec && dec.kind === 'switch' && dec.teamIdx === b.teamIdx; const used = d.slots.some((x, j) => j !== slot && x && x.kind === 'switch' && x.teamIdx === b.teamIdx);
                    return this.btn('Switch to ' + b.name + ' (' + b.hp + '/' + b.maxHp + ')', () => { d.slots[slot] = { kind: 'switch', teamIdx: b.teamIdx }; d.pendingTarget = null; this.render(); }, { class: 'sim-btn bench-btn' + (chosen ? ' sel' : ''), disabled: !a.canSwitch || used || b.hp <= 0, 'aria-pressed': chosen ? 'true' : 'false', title: a.canSwitch ? '' : 'Cannot switch' });
                }));
                const status = h('p', { class: 'sim-muted', text: dec ? 'Selected: ' + this.describe(a, dec, bt, side) : 'Choose a move or a switch.' });
                return h('fieldset', { class: 'sim-slot' }, [head, h('div', { class: 'sim-moves' }, moves), targets, toggles, h('details', {}, [h('summary', { text: 'Switch out' }), sw]), status]);
            });
            const ready = req.active.every((a, slot) => !a || d.slots[slot]);
            return h('div', {}, [h('h3', { text: bt.sides[side].name + ': choose actions' }), flash, slotsUi, h('div', { class: 'sim-actions' }, [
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
        viewLog(bt) {
            const h = this.h.bind(this); const turns = VM.logByTurn(bt, false); const shown = this.logLimit ? turns.slice(-this.logLimit) : turns;
            return h('section', { class: 'sim-card sim-log', 'aria-label': 'Battle log' }, [h('h3', { text: 'Battle log' }), turns.length > shown.length ? this.btn('Show all turns', () => { this.logLimit = 0; this.render(); }) : null,
                h('div', { class: 'sim-log-body', role: 'log' }, shown.map((g) => h('div', { class: 'sim-turn' }, [h('h4', { text: g.turn ? 'Turn ' + g.turn : 'Start' }), h('ul', {}, g.lines.map((l) => h('li', { class: 'log-' + l.kind, text: l.text })))])))]);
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
            const side = (i) => h('div', { class: 'sim-side' }, [h('h3', { text: v.sides[i].name }), h('div', { class: 'sim-actives' }, v.sides[i].active.map((m) => this.monCard(m, i === 0)))]);
            return h('div', { class: 'sim-screen' }, [h('section', { class: 'sim-card' }, [h('h2', { text: 'Replay: turn ' + bt.turn + (r.atEnd ? ' (end)' : '') }), h('p', { class: 'sim-muted', text: 'Seed ' + r.replay.seed }),
                h('div', { class: 'sim-arena' }, [side(1), side(0)]), h('div', { class: 'sim-actions' }, [this.btn('To start', () => { r.toTurn(0); this.render(); }), this.btn('Previous turn', () => { r.toTurn(Math.max(0, bt.turn - 1)); this.render(); }, { disabled: bt.turn <= 0 }),
                    this.btn('Next turn', () => { r.stepTurn(); this.render(); }, { disabled: r.atEnd, class: 'sim-btn primary', 'data-autofocus': '1' }), this.btn('To end', () => { r.finish(); this.render(); }, { disabled: r.atEnd }), this.btn('Back to setup', () => this.go('setup'))])]), this.viewLog(r.battle)]);
        }
    }
    function require_validate(app, slots) { return require_team().validateTeam(app.data, slots); }
    function require_team() { return (typeof module === 'object' && module.exports) ? require('../team.js') : (typeof Sim !== 'undefined' ? Sim.Team : globalThis.Sim.Team); }
    return App;
});
