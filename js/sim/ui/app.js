/**
 * Simulator tab UI (DOM). All battle logic lives in the engine; all non-DOM UI logic lives in viewmodel.js.
 * The DOM, data, calc env and download function are injected so the whole UI can be smoke-tested in Node with a fake DOM.
 * UMD: Node (require) and browser (window.Sim.App).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./viewmodel.js'), require('../prng.js'), require('./fieldfx.js'), require('../ai/coach.js'));
    else { root.Sim = root.Sim || {}; root.Sim.App = factory(root.Sim.ViewModel, root.Sim.PRNG, root.Sim.FieldFX, root.Sim.Coach); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (VM, PRNG, FieldFX, Coach) {
    'use strict';
    const STAT = { atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe', acc: 'Acc', eva: 'Eva' };
    const STATUS = { brn: 'BRN', par: 'PAR', psn: 'PSN', tox: 'TOX', slp: 'SLP', frz: 'FRZ' };
    const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
    const Data = (typeof module === 'object' && module.exports) ? require('../data.js') : (typeof globalThis !== 'undefined' ? globalThis : window).Sim.Data;
    const DEFAULT_TRAINERS = ['red', 'blue']; // by side
    /** Suggestions for the trainer box; any other Showdown trainer sprite name works too. */
    const TRAINER_IDEAS = ['red', 'blue', 'ethan', 'lyra', 'brendan', 'may', 'lucas', 'dawn', 'hilbert', 'hilda', 'nate', 'rosa', 'calem', 'serena', 'elio', 'selene', 'victor', 'gloria', 'n', 'aaron', 'cynthia', 'steven', 'wallace', 'lance', 'alder', 'iris', 'diantha', 'leon', 'geeta', 'nemona', 'arven', 'penny', 'brock', 'misty', 'raihan', 'marnie', 'hop', 'oak', 'giovanni', 'volo'];
    function trueRandInt(n, win) {
        if (!(n > 0)) return 0;
        const c = (win && win.crypto) || (typeof globalThis !== 'undefined' && globalThis.crypto);
        if (c && typeof c.getRandomValues === 'function') {
            const buf = new Uint32Array(1);
            const limit = Math.floor(0x100000000 / n) * n;
            let x;
            do {
                c.getRandomValues(buf);
                x = buf[0];
            } while (x >= limit);
            return x % n;
        }
        return Math.floor(Math.random() * n);
    }
    // nature -> [boosted stat, lowered stat]
    const NATURE = { adamant: ['atk', 'spa'], bold: ['def', 'atk'], brave: ['atk', 'spe'], calm: ['spd', 'atk'], careful: ['spd', 'spa'], gentle: ['spd', 'def'], hasty: ['spe', 'def'], impish: ['def', 'spa'], jolly: ['spe', 'spa'], lax: ['def', 'spd'], lonely: ['atk', 'def'], mild: ['spa', 'def'], modest: ['spa', 'atk'], naive: ['spe', 'spd'], naughty: ['atk', 'spd'], quiet: ['spa', 'spe'], rash: ['spa', 'spd'], relaxed: ['def', 'spe'], sassy: ['spd', 'spe'], timid: ['spe', 'atk'] };

    class App {
        constructor(o) {
            this.doc = o.doc; this.root = o.root; this.env = o.env; this.data = o.data; this.library = o.library || []; this.download = o.download || function () {};
            this.announceEl = o.announce || null; this.ai = o.ai || null; this.reduced = !!o.reducedMotion; this.win = o.win || (typeof window !== 'undefined' ? window : {});
            this.screen = 'setup'; this.battleType = 'doubles'; this.seed = VM.randomSeed(); this.mode = 'ai'; this.watchAi = ['heuristic', 'heuristic']; this.tera = false; this.dynamax = false; this.errors = []; this.session = null; this.replayer = null;
            const byName = (a, b) => a.localeCompare(b);
            this.championsPokemon = this.data.pokemon.filter((p) => this.data.isChampionsSpecies(p) && !this.data.isMegaForme(p) && Array.isArray(p.Moves) && p.Moves.length && p.Ability).map((p) => p.Name).sort(byName);
            this.allPokemon = this.data.pokemon.filter((p) => !this.data.isMegaForme(p)).map((p) => p.Name).sort(byName);
            this.availablePokemon = this.allPokemon;
            this.savedFormats = []; this.formatId = 'champions-doubles'; this.formatMessage = ''; this.formatPokemonFilter = ''; this.formatEditorOpen = false;
            this.formatConfig = this.presetFormat(this.formatId);
            try {
                const rawFormats = this.win.localStorage && this.win.localStorage.getItem('sim_formats');
                if (rawFormats) {
                    const parsed = JSON.parse(rawFormats);
                    if (!Array.isArray(parsed)) throw new Error('Saved formats must be a list.');
                    this.savedFormats = parsed.filter((f) => f && typeof f.id === 'string' && typeof f.name === 'string' && f.name.trim())
                        .map((f) => {
                            const allowNonChampions = f.allowNonChampions === true;
                            const roster = allowNonChampions ? this.allPokemon : this.championsPokemon;
                            return { id: f.id, name: f.name.trim(), tera: !!f.tera, dynamax: !!f.dynamax, itemClause: f.itemClause !== false, speciesClause: f.speciesClause !== false,
                                allowNonChampions, availablePokemon: roster.filter((name) => Array.isArray(f.availablePokemon) && f.availablePokemon.includes(name)) };
                        });
                }
            } catch (e) { this.formatMessage = 'Saved formats could not be loaded: ' + e.message; }
            this.draft = null; this.showPreview = false; this.pass = null; this.logLimit = 3; this.previewPick = []; this.lastLogLen = 0;
            this.aiKind = 'heuristic'; this.sideAI = [this.ai && this.ai.isHybrid ? 'hybrid' : 'heuristic', 'heuristic']; // the opponent defaults to the Heuristic AI
            this.prevHp = {}; this._nextHp = {}; this._kb = null; this._prompt = null; this.logTurn = null; this.scene = 'auto'; this.sound = false; this.speed = 0.75;
            this.musicVol = 0.45; this.musicMuted = false; this._bgm = null; this._bgmTrack = null;
            this._bgmTracks = ['music-1.mp3', 'music-2.mp3', 'music-3.mp3', 'music-4.mp3', 'music-5.mp3'];
            this._sfxExts = ['wav', 'mp3', 'ogg', 'm4a', 'aac', 'flac', 'webm', 'opus'];
            this._sfxCache = {};
            this.coachMode = 'silent'; this.coachEngine = 'auto'; this.coach = null; this.coachHintOpen = false; this.coachFilter = 'all'; this._coachEl = null;
            this.sheet = 'closed'; this.hideFoe = false; this.teamNames = ['', ''];
            try {
                const ls = this.win.localStorage;
                if (ls) {
                    this.scene = ls.getItem('sim_scene') || 'auto';
                    this.sound = ls.getItem('sim_sound') === '1';
                    this.speed = Number(ls.getItem('sim_speed')) || 0.75;
                    const mv = ls.getItem('sim_music_vol');
                    if (mv !== null && mv !== '') this.musicVol = Math.max(0, Math.min(1, Number(mv)));
                    this.musicMuted = ls.getItem('sim_music_muted') === '1';
                    this.hideFoe = ls.getItem('sim_hide_foe') === '1';
                    this.coachMode = ls.getItem('sim_coach_mode') || 'silent';
                    this.coachEngine = ls.getItem('sim_coach_engine') || 'auto';
                }
            } catch (e) { /* storage is optional */ }
            if (this.doc && this.doc.addEventListener) this.doc.addEventListener('keydown', (e) => this.onKey(e));
            this.batch = {
                n: 100, opp: 'all', run: null, running: false, randomSeeds: false, statsTeam: 0, listOpen: false, error: '', skipped: 0, label: '',
                oppSort: { key: 'winRate', dir: -1 },
                monSort: { key: 'dealt', dir: -1 },
                pairSort: { key: 'games', dir: -1 },
                matchSort: { key: 'index', dir: 1 },
                matchFilter: 'all',
                chartMetric: 'dealt',
                oppQuery: '', oppPage: 0, matchPage: 0, oppSelectQuery: ''
            }; this.batchEl = null;
            this.sel = [this._newSel(), this._newSel()];
            this.loadTeamSources(); this.saved = VM.savedTeams(this.data, this.library);
            const _Props = (this.win && this.win.Sim && this.win.Sim.Props) || (globalThis.Sim && globalThis.Sim.Props);
            if (_Props && _Props.loadStadium) _Props.loadStadium(this.scene && this.scene !== 'auto' ? this.scene : 'meadow');
        }
        _newSel() { return { mode: 'best', ids: [], best: 0, saved: 0, paste: '', filter: '', proq: '', proPage: 0, random: null, drawSeed: VM.randomSeed() }; }

        // -------------------------------------------------------------- trainer sprites and Pro Team pools
        /** What the player typed for each side ('' = automatic). Read once from storage. */
        trainerChoices() {
            if (!this.trainers) {
                this.trainers = ['', ''];
                try { const ls = this.win.localStorage; if (ls) this.trainers = [0, 1].map((i) => Data.trainerSlug(ls.getItem('sim_trainer_' + i))); } catch (e) { /* storage is optional */ }
            }
            return this.trainers;
        }
        setTrainer(i, value) {
            const id = Data.trainerSlug(value); this.trainerChoices()[i] = id;
            try { if (this.win.localStorage) this.win.localStorage.setItem('sim_trainer_' + i, id); } catch (e) { /* storage is optional */ }
        }
        /** The Pro Team's own trainer for the current selection, else the side's default. */
        autoTrainer(i) {
            const x = this.sel[i]; const b = x.mode === 'best' ? this.best[x.best] : null;
            return (b && b.trainer) || DEFAULT_TRAINERS[i];
        }
        /** Sprite id side i battles with: the player's own choice first, then the Pro Team's ('none' hides it). */
        trainerFor(i) {
            const own = (this.ranked && i === 1) ? '' : this.trainerChoices()[i]; // a ladder opponent keeps its team's trainer
            return own || this.autoTrainer(i);
        }
        /** <img> of a trainer, or null for 'none'. An unknown name falls back to the side's default sprite, then hides. */
        trainerImg(id, side, cls) {
            const url = Data.trainerUrl(id); if (!url || id === 'none') return null;
            const img = this.h('img', { class: cls, src: url, alt: '', draggable: 'false', 'data-trainer': id });
            let retried = id === DEFAULT_TRAINERS[side];
            if (img.addEventListener) img.addEventListener('error', () => { if (retried) { img.style.display = 'none'; return; } retried = true; img.src = Data.trainerUrl(DEFAULT_TRAINERS[side]); });
            return img;
        }
        /** Trainer sprite picker for side i. refresh() redraws the preview after the team selection changes. */
        trainerField(i) {
            const h = this.h.bind(this); const listId = 'sim-trainers-' + i;
            const who = i === 0 ? (this.mode === 'watch' ? 'Side 1' : 'Your') : (this.mode === 'watch' ? 'Side 2' : this.mode === 'hotseat' ? 'Player 2' : 'Opponent');
            const label = who + ' trainer sprite';
            const input = h('input', { type: 'text', class: 'sim-input', list: listId, 'aria-label': label, autocomplete: 'off', spellcheck: 'false' });
            input.value = this.trainerChoices()[i];
            const shot = h('span', { class: 'sim-trainer-shot' }); const note = h('span', { class: 'sim-muted sim-trainer-note', role: 'status' });
            const refresh = () => {
                const id = this.trainerFor(i); shot.textContent = ''; note.textContent = id === 'none' ? 'Hidden in battle.' : '';
                input.setAttribute('placeholder', 'Automatic: ' + this.autoTrainer(i));
                const url = Data.trainerUrl(id); if (!url || id === 'none') return;
                const img = h('img', { class: 'sim-trainer-img', src: url, alt: id });
                if (img.addEventListener) img.addEventListener('error', () => { img.style.display = 'none'; note.textContent = 'No sprite called "' + id + '". Check the spelling.'; });
                shot.appendChild(img);
            };
            input.addEventListener('change', () => {
                const typed = String(input.value || '').trim();
                if (typed && !Data.trainerSlug(typed)) { note.textContent = 'Use a Showdown trainer name such as aaron, or its sprite link.'; return; }
                this.setTrainer(i, typed); input.value = this.trainerChoices()[i]; refresh();
            });
            refresh();
            const el = h('div', { class: 'sim-trainer' }, [shot, h('label', { class: 'sim-trainer-pick' }, [h('span', { text: 'Trainer sprite' }), input]),
                h('datalist', { id: listId }, TRAINER_IDEAS.concat('none').map((v) => h('option', { value: v }))), note]);
            return { el, refresh };
        }
        /** The slots Pro Team b fields for side i: pools (more than 6) are drawn for the current rules. */
        proSlotsFor(i, b) {
            return b.isPool ? VM.proSlots(this.data, b.entry, this.formatRules(), b.name + '|' + i + '|' + this.sel[i].drawSeed) : b.slots;
        }
        /** Everything a Pro Team can field (the whole pool). */
        proMembers(b) {
            if (!b.isPool) return b.slots;
            return b.members || (b.members = VM.proPool(this.data, b.entry));
        }
        redraw(i) { this.sel[i].drawSeed = VM.randomSeed(); this.render(); }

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
        displaySpeciesName(name) {
            const MS = this.win.MegaSprites;
            return MS && MS.formatPokemonName ? MS.formatPokemonName(name) : String(name || '');
        }
        /** Same resolver and fallback chain as the Builds page (js/mega-sprites.js); `item` switches a Mega Stone holder to its mega form. */
        spriteUrl(name, back, item, shiny) {
            const raw = String(name || '');
            const key = slug(raw);
            const dir = back ? (shiny ? 'ani-back-shiny' : 'ani-back') : (shiny ? 'ani-shiny' : 'ani');
            if (key === 'minior' || key === 'minior-meteor') {
                return 'https://play.pokemonshowdown.com/sprites/' + dir + '/minior-meteor.gif';
            }
            if (key === 'minior-core') {
                return 'https://play.pokemonshowdown.com/sprites/' + dir + '/minior.gif';
            }
            // Gigantamax sprites (explicit Showdown slugs including Urshifu forms)
            if (key === 'urshifu-rapidstrikegmax' || key === 'urshifu-rapid-strike-gmax') {
                return 'https://play.pokemonshowdown.com/sprites/' + dir + '/urshifu-rapidstrikegmax.gif';
            }
            if (key === 'urshifu-gmax') {
                return 'https://play.pokemonshowdown.com/sprites/' + dir + '/urshifu-gmax.gif';
            }
            if (/-gmax$/.test(key) || /gmax$/.test(key)) {
                return 'https://play.pokemonshowdown.com/sprites/' + dir + '/' + key + '.gif';
            }
            const FORM_SLUGS = {
                'castform-sunny': 'castform-sunny', 'castform-rainy': 'castform-rainy', 'castform-snowy': 'castform-snowy',
                'cherrim-sunshine': 'cherrim-sunshine',
                'cramorant-gulping': 'cramorant-gulping', 'cramorant-gorging': 'cramorant-gorging',
                'eiscue-ice': 'eiscue', 'eiscue-noice': 'eiscue-noice',
                'morpeko-hangry': 'morpeko-hangry',
                'darmanitan-zen': 'darmanitan-zen', 'darmanitan-galar-zen': 'darmanitan-galarzen',
                'wishiwashi-school': 'wishiwashi-school',
                'aegislash-blade': 'aegislash-blade',
                'zygarde-complete': 'zygarde-complete',
                'palafin-hero': 'palafin-hero',
                'mimikyu': 'mimikyu', 'mimikyu-busted': 'mimikyu-busted',
                'terapagos-terastal': 'terapagos-terastal', 'terapagos-stellar': 'terapagos-stellar',
                'ogerpon-teal-tera': 'ogerpon-teal-tera', 'ogerpon-wellspring-tera': 'ogerpon-wellspring-tera',
                'ogerpon-hearthflame-tera': 'ogerpon-hearthflame-tera', 'ogerpon-cornerstone-tera': 'ogerpon-cornerstone-tera'
            };
            if (FORM_SLUGS[key]) {
                return 'https://play.pokemonshowdown.com/sprites/' + dir + '/' + FORM_SLUGS[key] + '.gif';
            }
            if (/^(silvally|arceus)-/.test(key)) {
                return 'https://play.pokemonshowdown.com/sprites/' + dir + '/' + key + '.gif';
            }
            const MS = this.win.MegaSprites;
            if (!shiny && MS && MS.spriteUrl) { try { return MS.spriteUrl(name, { item: item || '', back: !!back }); } catch (e) { /* fall through */ } }
            const D = this.win.DexShared;
            if (!shiny && D) { for (const k of ['getSpriteUrl', 'spriteUrl', 'getSprite']) { if (typeof D[k] === 'function') { try { const u = D[k](name); if (typeof u === 'string' && u) return u; } catch (e) { /* fall through */ } } } }
            return 'https://play.pokemonshowdown.com/sprites/' + dir + '/' + slug(name).replace('-mega-', '-mega').replace(/-/g, '') + '.gif';
        }
        /** <img> for a Pokemon: src from spriteUrl() plus an error handler that walks the fallback chain. */
        spriteImg(name, attrs, item, back, shiny) {
            const img = this.h('img', Object.assign({ src: this.spriteUrl(name, back, item, shiny), alt: '', class: 'sim-sprite' }, attrs || {}));
            const MS = this.win.MegaSprites;
            if (!shiny && MS && MS.spriteError && img.addEventListener) img.addEventListener('error', () => MS.spriteError(img, name, { item: item || '', back: !!back }));
            else if (shiny && img.addEventListener) {
                let triedNormal = false;
                img.addEventListener('error', () => {
                    if (triedNormal) return; triedNormal = true;
                    img.src = this.spriteUrl(name, back, item, false);
                });
            }
            return img;
        }

        // -------------------------------------------------------------- render dispatch
        render() {
            // never redraw the field while a turn is still playing on it; finishChange() redraws once it is done
            if (this.busy && this._playScene && this._playScene.isConnected) {
                if (this.screen === 'battle' && this._playSession === this.session) return;
                if (this.screen === 'replay' && this._playReplay === this.replayer) return;
            }
            const view = this.screen === 'setup' ? this.viewSetup() : this.screen === 'preview' ? this.viewPreview() : this.screen === 'battle' ? this.viewBattle()
                : this.screen === 'result' ? this.viewResult() : this.screen === 'lobby' && this.viewLobby ? this.viewLobby() : this.screen === 'review' && this.viewReview ? this.viewReview() : this.viewReplay();
            if (this.root.replaceChildren) this.root.replaceChildren(view);
            else { this.root.textContent = ''; this.root.appendChild(view); }
            const af = this.root.querySelector ? this.root.querySelector('[data-autofocus]') : null;
            if (af && af.focus) { try { af.focus({ preventScroll: true }); } catch (e) { af.focus(); } }
        }
        go(screen) {
            if (screen === 'setup' && this.guardLeave && this.guardLeave() === false) return; // ranked / online games ask before they are given up
            if (screen === 'setup' && this.coach) { this.coach.cancel(); this.coach = null; }
            const isPlayScreen = (s) => s === 'battle' || s === 'replay';
            if (isPlayScreen(screen) && !isPlayScreen(this.screen)) this.startBattleMusic(true);
            else if (screen === 'setup' || screen === 'result') this.stopBattleMusic();
            this.screen = screen; this.syncPageSubtitle(); this.render();
            if ((screen === 'battle' || screen === 'preview' || screen === 'replay' || screen === 'result') && this.win && typeof this.win.scrollTo === 'function') {
                try { this.win.scrollTo({ top: 0, left: 0, behavior: 'instant' }); } catch (e) { this.win.scrollTo(0, 0); }
            }
        }
        syncPageSubtitle() {
            if (!this.doc || !this.doc.querySelector) return;
            const fmt = (this.formatConfig && this.formatConfig.name) || 'Champions Doubles';
            const modeLabel = this.battleType === 'singles' ? 'Singles' : 'Doubles';
            const badge = this.doc.querySelector('.sim-badge');
            if (badge) badge.textContent = modeLabel;
            const lead = this.doc.querySelector('.sim-lead');
            if (lead) {
                const extras = [];
                if (this.formatConfig && this.formatConfig.tera) extras.push('Tera');
                if (this.formatConfig && this.formatConfig.dynamax) extras.push('Dynamax');
                lead.textContent = fmt + ' · ' + modeLabel + (extras.length ? ' · ' + extras.join(' + ') : '') + ' · Build, preview, and battle.';
            }
        }
        startBattleMusic(forceNew) {
            if (typeof Audio !== 'function' || !this._bgmTracks || !this._bgmTracks.length) return;
            try {
                if (forceNew || !this._bgm) {
                    this.stopBattleMusic();
                    const pool = this._bgmTracks.length > 1 && this._bgmTrack
                        ? this._bgmTracks.filter((f) => f !== this._bgmTrack)
                        : this._bgmTracks;
                    const pick = pool[Math.floor(Math.random() * pool.length)];
                    this._bgmTrack = pick;
                    const audio = new Audio('../assets/music/themes/' + pick);
                    audio.loop = false;
                    audio.preload = 'auto';
                    audio.addEventListener('ended', () => {
                        if ((this.screen === 'battle' || this.screen === 'replay') && this._bgm === audio) this.startBattleMusic(true);
                    });
                    this._bgm = audio;
                }
                this._bgm.volume = this.musicMuted ? 0 : Math.max(0, Math.min(1, this.musicVol));
                this._bgm.muted = !!this.musicMuted;
                if (this.musicMuted || this.musicVol <= 0) return;
                const pr = this._bgm.play();
                if (pr && typeof pr.catch === 'function') {
                    pr.catch(() => {
                        if (this._bgmUnlock || !this.doc || !this.doc.addEventListener) return;
                        const unlock = () => {
                            this._bgmUnlock = false;
                            if ((this.screen === 'battle' || this.screen === 'replay') && this._bgm && !this.musicMuted && this.musicVol > 0) {
                                this._bgm.play().catch(() => {});
                            }
                        };
                        this._bgmUnlock = true;
                        this.doc.addEventListener('pointerdown', unlock, { once: true });
                        this.doc.addEventListener('keydown', unlock, { once: true });
                    });
                }
            } catch (e) { /* audio is optional */ }
        }
        stopBattleMusic() {
            if (!this._bgm) return;
            try { this._bgm.pause(); this._bgm.currentTime = 0; } catch (e) { /* ignore */ }
            this._bgm = null;
        }
        setMusicVol(val) {
            const v = Math.max(0, Math.min(1, Number(val)));
            this.musicVol = isFinite(v) ? v : 0.45;
            if (this.musicVol > 0 && this.musicMuted) this.musicMuted = false;
            try {
                if (this.win.localStorage) {
                    this.win.localStorage.setItem('sim_music_vol', String(this.musicVol));
                    this.win.localStorage.setItem('sim_music_muted', this.musicMuted ? '1' : '0');
                }
            } catch (e) { /* ignore */ }
            if (this._bgm) {
                this._bgm.volume = this.musicMuted ? 0 : this.musicVol;
                this._bgm.muted = !!this.musicMuted;
                if (!this.musicMuted && this.musicVol > 0 && (this.screen === 'battle' || this.screen === 'replay') && this._bgm.paused) {
                    this._bgm.play().catch(() => {});
                }
            } else if (!this.musicMuted && this.musicVol > 0 && (this.screen === 'battle' || this.screen === 'replay')) {
                this.startBattleMusic(false);
            }
        }
        toggleMusicMute() {
            this.musicMuted = !this.musicMuted;
            try { if (this.win.localStorage) this.win.localStorage.setItem('sim_music_muted', this.musicMuted ? '1' : '0'); } catch (e) { /* ignore */ }
            if (this._bgm) {
                this._bgm.muted = !!this.musicMuted;
                this._bgm.volume = this.musicMuted ? 0 : this.musicVol;
                if (!this.musicMuted && this.musicVol > 0 && (this.screen === 'battle' || this.screen === 'replay')) this._bgm.play().catch(() => {});
                else if (this.musicMuted) { try { this._bgm.pause(); } catch (e) { /* ignore */ } }
            } else if (!this.musicMuted && (this.screen === 'battle' || this.screen === 'replay')) {
                this.startBattleMusic(false);
            }
        }

        // -------------------------------------------------------------- setup
        presetFormat(id) {
            const anythingGoes = id === 'anything-goes';
            const saved = String(id || '').startsWith('saved:') ? this.savedFormats.find((f) => f.id === String(id).slice(6)) : null;
            const source = saved || (anythingGoes ? {
                name: 'Anything Goes', tera: false, dynamax: false, itemClause: false, speciesClause: false, allowNonChampions: true, availablePokemon: this.allPokemon
            } : {
                name: 'Champions Doubles', tera: false, dynamax: false, itemClause: true, speciesClause: true, allowNonChampions: false, availablePokemon: this.championsPokemon
            });
            const allowNonChampions = source.allowNonChampions === true;
            const roster = allowNonChampions ? this.allPokemon : this.championsPokemon;
            return { name: source.name, tera: !!source.tera, dynamax: !!source.dynamax, itemClause: source.itemClause !== false, speciesClause: source.speciesClause !== false,
                allowNonChampions, availablePokemon: roster.filter((name) => source.availablePokemon.includes(name)) };
        }
        /** Library builds and Pro Teams for the chosen battle type. Singles uses Doubles Pro Teams until best_teams.json has Singles ones. */
        loadTeamSources() {
            const format = String(this.battleType || '').startsWith('singles') ? 'Singles' : 'Doubles';
            this.lib = VM.libraryBuilds(this.data, format);
            const own = VM.bestTeams(this.data, format);
            this.best = own.length ? own : VM.bestTeams(this.data, 'Doubles');
        }
        setBattleType(id) {
            const next = require_team().BATTLE_TYPES[id] ? id : 'doubles';
            const names = (this.sel || []).map((x) => ((this.best && this.best[x.best]) || {}).name);
            this.battleType = next; this.loadTeamSources();
            (this.sel || []).forEach((x, i) => { const k = this.best.findIndex((b) => b.name === names[i]); x.best = k >= 0 ? k : 0; x.proPage = 0; });
            this.previewPick = [];
        }
        battleTypes() { return require_team().BATTLE_TYPES; }
        battleTypeSelect() {
            const types = this.battleTypes();
            const sel = this.h('select', { class: 'sim-input', 'aria-label': 'Battle type' }, Object.keys(types).map((id) => this.h('option', { value: id, text: types[id].name })));
            sel.value = this.battleType || 'doubles';
            sel.addEventListener('change', () => { this.setBattleType(sel.value); this.render(); });
            return this.h('label', { class: 'sim-field' }, ['Battle type ', sel]);
        }
        formatRoster() { return this.formatConfig.allowNonChampions ? this.allPokemon : this.championsPokemon; }
        formatRules() {
            return { ...require_team().battleTypeRules(this.battleType), tera: !!this.formatConfig.tera, dynamax: !!this.formatConfig.dynamax, itemClause: !!this.formatConfig.itemClause, speciesClause: !!this.formatConfig.speciesClause,
                allowNonChampions: !!this.formatConfig.allowNonChampions, availablePokemon: this.formatConfig.availablePokemon.slice(), formatName: this.formatConfig.name };
        }
        markFormatCustom() {
            this.formatId = 'custom'; this.formatConfig.name = 'Custom format'; this.tera = this.formatConfig.tera; this.dynamax = this.formatConfig.dynamax;
        }
        teamFor(i) {
            const s = this.sel[i];
            let team;
            if (s.mode === 'library') team = VM.fromBuildIds(this.data, s.ids);
            else if (s.mode === 'best') { const b = this.best[s.best]; team = b ? { slots: this.proSlotsFor(i, b) } : { slots: [], validation: { ok: false, errors: ['No Pro Teams available'] } }; }
            else if (s.mode === 'saved') { const t = this.saved[s.saved]; team = t ? { slots: t.slots, warnings: t.parseWarnings } : { slots: [], validation: { ok: false, errors: ['No saved teams in the Team Builder yet'] } }; }
            else if (s.mode === 'random') team = s.random ? { slots: s.random } : { slots: [], validation: { ok: false, errors: ['Press "Roll a random team"'] } };
            else { const r = VM.fromPaste(this.data, s.paste); team = { slots: r.slots, warnings: r.parseWarnings }; }
            if (team.slots) team.validation = require_team().validateTeam(this.data, team.slots, this.formatRules());
            return team;
        }
        trainerName(teamName) {
            const match = /^(.+?)['’]s team(?:\s|$)/i.exec(String(teamName || '').trim());
            return match ? match[1].trim() : 'Opponent';
        }
        roll(i) { this.sel[i].random = VM.randomLegalTeam(this.data, (n) => trueRandInt(n, this.win), 6, this.formatRules()); this.render(); }
        saveFormat(name) {
            const label = String(name || '').trim();
            if (!label) { this.formatMessage = 'Enter a name before saving this format.'; this.render(); return; }
            const prior = this.savedFormats.find((f) => f.name.toLowerCase() === label.toLowerCase());
            const saved = { id: prior ? prior.id : 'format-' + Date.now(), name: label, tera: !!this.formatConfig.tera, dynamax: !!this.formatConfig.dynamax,
                itemClause: !!this.formatConfig.itemClause, speciesClause: !!this.formatConfig.speciesClause, allowNonChampions: !!this.formatConfig.allowNonChampions,
                availablePokemon: this.formatConfig.availablePokemon.slice() };
            this.savedFormats = this.savedFormats.filter((f) => f.id !== saved.id).concat([saved]);
            this.formatId = 'saved:' + saved.id; this.formatConfig = this.presetFormat(this.formatId); this.tera = this.formatConfig.tera; this.dynamax = this.formatConfig.dynamax;
            try {
                if (!this.win.localStorage) throw new Error('Local storage is unavailable.');
                this.win.localStorage.setItem('sim_formats', JSON.stringify(this.savedFormats));
                this.formatMessage = 'Saved format "' + label + '".';
            } catch (e) { this.formatMessage = 'Format could not be saved: ' + e.message; }
            this.render();
        }
        deleteFormat() {
            if (!this.formatId.startsWith('saved:')) return;
            this.savedFormats = this.savedFormats.filter((f) => f.id !== this.formatId.slice(6));
            this.formatId = 'champions-doubles'; this.formatConfig = this.presetFormat(this.formatId); this.tera = this.formatConfig.tera; this.dynamax = this.formatConfig.dynamax;
            try {
                if (!this.win.localStorage) throw new Error('Local storage is unavailable.');
                this.win.localStorage.setItem('sim_formats', JSON.stringify(this.savedFormats));
                this.formatMessage = 'Deleted saved format.';
            } catch (e) { this.formatMessage = 'Format could not be deleted: ' + e.message; }
            this.render();
        }
        viewSetup() {
            const h = this.h.bind(this);
            if (this.playMode && this.playMode !== 'practice' && this.viewPlayMode) return this.viewPlayMode();
            const seedInput = h('input', { type: 'text', class: 'sim-input', value: this.seed, 'aria-label': 'Random seed' }); seedInput.addEventListener('input', () => { this.seed = seedInput.value; });
            const formatSelect = h('select', { class: 'sim-input', 'aria-label': 'Battle format' }, [
                h('option', { value: 'champions-doubles', text: 'Champions Doubles' }),
                h('option', { value: 'anything-goes', text: 'Anything Goes' }),
                h('option', { value: 'custom', text: 'Custom format' })
            ].concat(this.savedFormats.map((f) => h('option', { value: 'saved:' + f.id, text: f.name }))));
            formatSelect.value = this.formatId;
            formatSelect.addEventListener('change', () => {
                this.formatId = formatSelect.value;
                if (this.formatId !== 'custom') this.formatConfig = this.presetFormat(this.formatId);
                else this.formatConfig.name = 'Custom format';
                this.tera = this.formatConfig.tera; this.dynamax = this.formatConfig.dynamax; this.formatMessage = ''; this.render();
            });
            const formatName = h('input', { type: 'text', class: 'sim-input', value: this.formatConfig.name, 'aria-label': 'Saved format name', placeholder: 'Format name' });
            const availablePokemon = this.formatRoster();
            const availableCount = h('span', { class: 'sim-muted', text: this.formatConfig.availablePokemon.length + ' / ' + availablePokemon.length + ' Pokemon available' });
            const availableList = h('div', { class: 'sim-format-pokemon-list', role: 'group', 'aria-label': 'Available Pokemon' });
            const fillAvailable = () => {
                availableList.textContent = '';
                const query = this.formatPokemonFilter.toLowerCase();
                availablePokemon.filter((name) => !query || name.toLowerCase().includes(query)).forEach((name) => {
                    const cb = h('input', { type: 'checkbox', checked: this.formatConfig.availablePokemon.includes(name), 'aria-label': 'Available Pokemon: ' + name });
                    cb.addEventListener('change', () => {
                        this.formatConfig.availablePokemon = cb.checked
                            ? this.formatConfig.availablePokemon.concat([name])
                            : this.formatConfig.availablePokemon.filter((x) => x !== name);
                        this.markFormatCustom(); formatSelect.value = 'custom'; formatName.value = this.formatConfig.name;
                        availableCount.textContent = this.formatConfig.availablePokemon.length + ' / ' + availablePokemon.length + ' Pokemon available';
                    });
                    availableList.appendChild(h('label', { class: 'sim-row' }, [cb, ' ', name]));
                });
            };
            const availableSearch = h('input', { type: 'search', class: 'sim-input', placeholder: 'Filter Pokemon', 'aria-label': 'Filter available Pokemon' });
            availableSearch.value = this.formatPokemonFilter;
            availableSearch.addEventListener('input', () => { this.formatPokemonFilter = availableSearch.value; fillAvailable(); });
            const optionToggle = (label, key, aria) => {
                const cb = h('input', { type: 'checkbox', checked: this.formatConfig[key], 'aria-label': aria });
                cb.addEventListener('change', () => { this.formatConfig[key] = cb.checked; this.markFormatCustom(); formatSelect.value = 'custom'; formatName.value = this.formatConfig.name; });
                return h('label', { class: 'sim-field sim-check' }, [cb, ' ' + label]);
            };
            fillAvailable();
            const rules = h('div', { class: 'sim-rules' }, [
                h('label', { class: 'sim-field' }, ['Seed ', seedInput]),
                this.btn('New seed', () => { this.seed = VM.randomSeed(); this.render(); }),
                this.battleTypeSelect(),
                h('label', { class: 'sim-field' }, ['Format ', formatSelect]),
                this.btn(this.formatEditorOpen ? 'Hide format editor' : 'Edit format', () => { this.formatEditorOpen = !this.formatEditorOpen; this.render(); }, { class: 'sim-btn sim-pill', 'aria-expanded': this.formatEditorOpen ? 'true' : 'false' }),
                optionToggle('Terastallization', 'tera', 'Terastallization allowed'),
                optionToggle('Dynamax', 'dynamax', 'Dynamax allowed'),
                optionToggle('Species clause', 'speciesClause', 'Species clause enabled'),
                optionToggle('Item clause', 'itemClause', 'Item clause enabled'),
                (() => {
                    const cb = h('input', { type: 'checkbox', checked: !!this.hideFoe, 'aria-label': 'Hide opponent team from the start' });
                    cb.addEventListener('change', () => {
                        this.hideFoe = cb.checked;
                        try { if (this.win.localStorage) this.win.localStorage.setItem('sim_hide_foe', this.hideFoe ? '1' : '0'); } catch (e) { /* ignore */ }
                        this.render();
                    });
                    return h('label', { class: 'sim-field sim-check' }, [cb, ' Hide opponent']);
                })(),
                (() => {
                    const mute = h('input', { type: 'checkbox', checked: !!this.musicMuted, 'aria-label': 'Mute battle music' });
                    const vol = h('input', { type: 'range', class: 'bx-vol-slider', min: '0', max: '1', step: '0.05', value: String(this.musicMuted ? 0 : this.musicVol), 'aria-label': 'Battle music volume' });
                    mute.addEventListener('change', () => { this.musicMuted = !mute.checked; this.toggleMusicMute(); this.render(); });
                    vol.addEventListener('input', () => { this.setMusicVol(vol.value); mute.checked = this.musicMuted; });
                    return h('label', { class: 'sim-field bx-music-ctrl' }, [mute, ' Mute music ', vol]);
                })(),
                (() => {
                    const cb = h('input', { type: 'checkbox', checked: !!this.formatConfig.allowNonChampions, 'aria-label': 'Disable inChampions filter (allow all Pokemon)' });
                    cb.addEventListener('change', () => {
                        this.formatConfig.allowNonChampions = cb.checked;
                        this.formatConfig.availablePokemon = this.formatRoster().slice();
                        this.markFormatCustom();
                        this.render();
                    });
                    return h('label', { class: 'sim-field sim-check' }, [cb, ' Allow non-Champions']);
                })(),
                h('label', { class: 'sim-field' }, ['Opponent ', (() => {
                    const sel = h('select', { class: 'sim-input', 'aria-label': 'Opponent type' }, [
                        h('option', { value: 'random', text: 'Random legal-move bot' })].concat(
                            this.aiChoices().filter((c) => c.id !== 'random').map((c) => h('option', { value: 'ai:' + c.id, text: c.name })),
                            [h('option', { value: 'watch', text: 'Watch AI vs AI' }), h('option', { value: 'hotseat', text: 'Hot-seat (you control both sides)' })]
                        ));
                    sel.value = this.mode === 'ai' ? 'ai:' + this.aiKind : this.mode; sel.addEventListener('change', () => { const [mode, kind] = sel.value.split(':'); this.mode = mode; if (kind) this.aiKind = kind; this.render(); }); return sel;
                })()]),
                this.mode === 'watch' ? h('label', { class: 'sim-field' }, ['Side 1 AI ', (() => {
                    const sel = h('select', { class: 'sim-input', 'aria-label': 'Side 1 AI' }, this.aiChoices().map((c) => h('option', { value: c.id, text: c.name })));
                    sel.value = this.choice(this.watchAi[0]).id;
                    sel.addEventListener('change', () => { this.watchAi[0] = sel.value; });
                    return sel;
                })()]) : null,
                this.mode === 'watch' ? h('label', { class: 'sim-field' }, ['Side 2 AI ', (() => {
                    const sel = h('select', { class: 'sim-input', 'aria-label': 'Side 2 AI' }, this.aiChoices().map((c) => h('option', { value: c.id, text: c.name })));
                    sel.value = this.choice(this.watchAi[1]).id;
                    sel.addEventListener('change', () => { this.watchAi[1] = sel.value; });
                    return sel;
                })()]) : null,
                h('label', { class: 'sim-field' }, ['Live Coach ', (() => {
                    const sel = h('select', { class: 'sim-input', 'aria-label': 'Live Coach mode' }, [
                        h('option', { value: 'silent', text: 'Hidden (post-match analysis)' }),
                        h('option', { value: 'hint', text: 'Optional in-battle hint' }),
                        h('option', { value: 'off', text: 'Off' })
                    ]);
                    sel.value = this.coachMode;
                    sel.addEventListener('change', () => {
                        this.coachMode = sel.value;
                        try { if (this.win.localStorage) this.win.localStorage.setItem('sim_coach_mode', this.coachMode); } catch (e) { /* ignore */ }
                    });
                    return sel;
                })()]),
                (this.ai && this.ai.isHybrid) ? h('label', { class: 'sim-field' }, ['Coach AI ', (() => {
                    const sel = h('select', { class: 'sim-input', 'aria-label': 'Coach AI engine' }, [
                        h('option', { value: 'auto', text: 'Hybrid AI (with Heuristic)' }),
                        h('option', { value: 'heuristic', text: 'Heuristic AI only' })
                    ]);
                    sel.value = this.coachEngine;
                    sel.addEventListener('change', () => {
                        this.coachEngine = sel.value;
                        try { if (this.win.localStorage) this.win.localStorage.setItem('sim_coach_engine', this.coachEngine); } catch (e) { /* ignore */ }
                    });
                    return sel;
                })()]) : null,
            ]);
            const formatTools = this.formatEditorOpen ? h('section', { class: 'sim-format-tools' }, [
                h('p', { class: 'sim-muted', text: 'Anything Goes ignores the inChampions restriction and allows every non-Mega Pokemon in the data. Non-Champions sets need an ability and moves present in the global data; no species learnset is available for them.' }),
                h('div', { class: 'sim-format-save' }, [formatName,
                    this.btn('Save format', () => this.saveFormat(formatName.value)),
                    this.formatId.startsWith('saved:') ? this.btn('Delete saved format', () => this.deleteFormat()) : null]),
                h('div', { class: 'sim-format-roster-head' }, [h('strong', { text: 'Available Pokemon' }), availableCount,
                    this.btn('Select all', () => { this.formatConfig.availablePokemon = availablePokemon.slice(); this.markFormatCustom(); formatSelect.value = 'custom'; formatName.value = this.formatConfig.name; fillAvailable(); availableCount.textContent = this.formatConfig.availablePokemon.length + ' / ' + availablePokemon.length + ' Pokemon available'; }, { class: 'sim-btn sim-pill' }),
                    this.btn('Clear', () => { this.formatConfig.availablePokemon = []; this.markFormatCustom(); formatSelect.value = 'custom'; formatName.value = this.formatConfig.name; fillAvailable(); availableCount.textContent = '0 / ' + availablePokemon.length + ' Pokemon available'; }, { class: 'sim-btn sim-pill' })]),
                availableSearch, availableList,
                this.formatMessage ? h('p', { class: 'sim-muted', role: 'status', text: this.formatMessage }) : null
            ]) : (this.formatMessage ? h('p', { class: 'sim-muted', role: 'status', text: this.formatMessage }) : null);
            const pickers = h('div', { class: 'sim-grid2' }, [0, 1].map((i) => this.viewPicker(i)));
            const errs = this.errors.length ? h('div', { class: 'sim-errors', role: 'alert' }, [h('strong', { text: 'Fix these first:' }), h('ul', {}, this.errors.map((e) => h('li', { text: e })))]) : null;
            const replay = h('details', { class: 'sim-card sim-replay-card' }, [h('summary', { text: 'Load a replay' }), h('p', { class: 'sim-muted', text: 'Paste a replay JSON (exported from a finished battle) or choose a file.' }), (() => {
                const ta = h('textarea', { class: 'sim-input sim-paste', rows: 4, 'aria-label': 'Replay JSON', placeholder: 'Paste exported replay JSON here…' }); const msg = h('p', { class: 'sim-error', role: 'alert' });
                const run = (text) => { try { this.loadReplay(text); } catch (e) { msg.textContent = e.message; } };
                const file = h('input', { type: 'file', class: 'sim-file', accept: '.json,application/json', 'aria-label': 'Replay file' });
                file.addEventListener('change', () => { const f = file.files && file.files[0]; if (!f) return; const r = new this.win.FileReader(); r.onload = () => run(String(r.result)); r.readAsText(f); });
                return h('div', { class: 'sim-replay-body' }, [ta, h('div', { class: 'sim-actions' }, [this.btn('Open replay', () => run(ta.value)), file]), msg]);
            })()]);
            const startBar = h('div', { class: 'sim-actions sim-setup-cta sim-setup-cta-top' }, [
                this.btn(this.mode === 'watch' ? 'Watch AI vs AI' : 'Start battle', () => this.start(), { class: 'sim-btn primary', 'data-autofocus': '1' })
            ]);
            const teamPreview = h('div', { class: 'sim-grid2 sim-chosen-preview' }, [0, 1].map((i) => {
                const lbl = this.mode === 'watch' ? (i === 0 ? 'Side 1' : 'Side 2') : (i === 0 ? 'Your team' : (this.mode === 'hotseat' ? 'Player 2' : 'Opponent'));
                const isHiddenFoe = this.hideFoe && i === 1 && this.mode !== 'hotseat' && this.mode !== 'watch';
                return h('div', { class: 'sim-chosen-box' }, [h('div', { class: 'sim-chosen-lbl', text: lbl }), h('div', { class: 'sim-summary-host', 'data-chosen-host': String(i) }, [isHiddenFoe ? h('p', { class: 'sim-muted', text: 'Hidden until revealed in battle.' }) : this.teamSummary(i)])]);
            }));
            return h('div', { class: 'sim-screen' }, [h('section', { class: 'sim-card sim-setup-card' }, [h('h2', { text: 'Battle setup' }), this.viewModeTabs ? this.viewModeTabs() : null, rules, errs, startBar, teamPreview, formatTools, pickers]), this.viewBatch(), replay]);
        }
        viewPicker(i) {
            const h = this.h.bind(this); const s = this.sel[i]; const mode = this.mode;
            const title = this.mode === 'watch' ? (i === 0 ? 'Side 1 team (AI)' : 'Side 2 team (AI)') : (i === 0 ? 'Your team' : (mode === 'hotseat' ? 'Player 2 team' : 'Opponent team'));
            const modeSel = h('select', { class: 'sim-input', 'aria-label': title + ' source' }, [['best', 'Pro Teams'], ['library', 'Builds library'], ['saved', 'Saved (Team Builder)'], ['paste', 'Paste (PokePaste)'], ['random', 'Random legal team']].map(([v, t]) => h('option', { value: v, text: t })));
            modeSel.value = s.mode; modeSel.addEventListener('change', () => { s.mode = modeSel.value; this.render(); });
            const trainer = this.trainerField(i);
            const summaryHost = h('div', { class: 'sim-summary-host' }); const paint = () => {
                trainer.refresh();
                const isHiddenFoe = this.hideFoe && i === 1 && this.mode !== 'hotseat' && this.mode !== 'watch';
                summaryHost.textContent = ''; summaryHost.appendChild(isHiddenFoe ? h('p', { class: 'sim-muted', text: 'Hidden until revealed in battle.' }) : this.teamSummary(i));
                const topHost = this.root && this.root.querySelector ? this.root.querySelector('[data-chosen-host="' + i + '"]') : null;
                if (topHost) { topHost.textContent = ''; topHost.appendChild(isHiddenFoe ? h('p', { class: 'sim-muted', text: 'Hidden until revealed in battle.' }) : this.teamSummary(i)); }
            };
            let body;
            if (s.mode === 'best') body = this.viewProPicker(i, paint);
            else if (s.mode === 'saved') { if (!this.saved.length) body = h('p', { class: 'sim-muted', text: 'No saved teams yet. Save one in the Team Builder first.' }); else { const sel = h('select', { class: 'sim-input', 'aria-label': 'Saved team' }, this.saved.map((b, k) => h('option', { value: k, text: b.name }))); sel.value = String(s.saved); sel.addEventListener('change', () => { s.saved = +sel.value; this.render(); }); body = sel; } }
            else if (s.mode === 'paste') { const ta = h('textarea', { class: 'sim-input sim-paste', rows: 8, placeholder: 'Paste a PokePaste / Showdown team here', 'aria-label': 'PokePaste' }); ta.value = s.paste; ta.addEventListener('input', () => { s.paste = ta.value; }); body = h('div', {}, [ta, this.btn('Check team', () => this.render())]); }
            else if (s.mode === 'random') body = this.btn('Roll a random team', () => this.roll(i));
            else {
                const list = h('div', { class: 'sim-list', role: 'group', 'aria-label': 'Library builds' });
                const fill = () => {
                    list.textContent = ''; const q = s.filter.toLowerCase();
                    this.lib.filter((b) => !q || b.pokemon.toLowerCase().includes(q) || this.displaySpeciesName(b.pokemon).toLowerCase().includes(q)).forEach((b) => {
                        const selected = s.ids.includes(String(b.id)); const status = require_team().buildStatus(this.data, b, this.formatRules());
                        const cb = h('input', { type: 'checkbox', checked: selected, disabled: (!status.legal && !selected) || (!selected && s.ids.length >= 6) });
                        cb.addEventListener('change', () => { const id = String(b.id); if (cb.checked) { if (s.ids.length < 6) s.ids.push(id); } else s.ids = s.ids.filter((x) => x !== id); this.render(); });
                        list.appendChild(h('label', { class: 'sim-row' + (status.legal ? '' : ' illegal'), title: status.legal ? '' : status.errors.join('; ') }, [cb, ' ', this.displaySpeciesName(b.pokemon), b.isMeta ? h('span', { class: 'sim-tag', text: 'meta' }) : null, status.legal ? null : h('span', { class: 'sim-why', text: ' unavailable: ' + status.errors[0] })]));
                    });
                };
                const f = h('input', { type: 'search', class: 'sim-input', placeholder: 'Filter by Pokemon', 'aria-label': 'Filter builds' }); f.value = s.filter; f.addEventListener('input', () => { s.filter = f.value; fill(); });
                fill(); body = h('div', {}, [f, h('p', { class: 'sim-muted', text: s.ids.length + ' / 6 chosen' }), list]);
            }
            paint();
            return h('section', { class: 'sim-card sim-picker-card ' + (i === 0 ? 'sim-side-own' : 'sim-side-foe') }, [h('div', { class: 'sim-picker-head' }, [h('h3', { text: title }), h('label', { class: 'sim-field' }, ['Team source ', modeSel])]), trainer.el, body, summaryHost]);
        }
        /** Sprites, species list, legality and (collapsed) full sets of the team currently chosen for side i. */
        teamSummary(i) {
            const h = this.h.bind(this); const t = this.teamFor(i); const v = t.validation;
            const strip = t.slots.length ? h('div', { class: 'sim-team-sprites', 'aria-hidden': 'true' }, t.slots.map((x) => h('span', { class: 'sim-team-mon' + (x.mustBring ? ' must' : ''), title: this.displaySpeciesName(x.species) + (x.mustBring ? ' (must bring)' : '') }, this.spriteImg(x.species, { loading: 'lazy' }, x.item, false, x.shiny)))) : null;
            const pro = this.sel[i].mode === 'best' ? this.best[this.sel[i].best] : null;
            const musts = t.slots.filter((x) => x.mustBring).map((x) => this.displaySpeciesName(x.species));
            const poolNote = pro && pro.isPool ? h('div', { class: 'sim-pool-note' }, [h('span', { class: 'sim-muted', text: t.slots.length + ' drawn from a pool of ' + pro.entry.pool.length + '.' }), this.btn('Draw another ' + t.slots.length, () => this.redraw(i), { class: 'sim-btn sim-pill' })]) : null;
            const mustNote = musts.length ? h('p', { class: 'sim-must-note', text: 'Must bring: ' + musts.join(', ') }) : null;
            const sets = t.slots.length ? h('details', { class: 'sim-sets' }, [h('summary', { text: 'Show sets' }), h('ul', { class: 'sim-sets-list' }, t.slots.map((x) => h('li', {}, [
                h('strong', { text: this.displaySpeciesName(x.species) }), (x.item ? ' @ ' + x.item : ''), (x.ability ? ' | ' + x.ability : ''), (x.nature ? ' | ' + x.nature : ''),
                (() => { const sp = this.data.species(x.species); const tera = x.tera || (sp && sp.Type_1); return tera ? ' | Tera: ' + tera + (x.tera ? '' : ' (default)') : ''; })(),
                (x.moves && x.moves.length ? h('div', { class: 'sim-muted', text: x.moves.join(' / ') }) : null)])))]) : null;
            return h('div', { class: 'sim-summary' }, [strip, poolNote, mustNote, h('div', { class: 'sim-summary-meta' }, [v.ok ? h('span', { class: 'sim-ok', text: 'Legal' }) : null, h('span', { class: 'sim-summary-names' }, [h('strong', { text: t.slots.length + ' Pokemon: ' }), t.slots.map((x) => this.displaySpeciesName(x.species)).join(', ') || 'none'])]),
                v.ok ? null : h('ul', { class: 'sim-bad' }, v.errors.slice(0, 6).map((e) => h('li', { text: e }))), (v.errors.length > 6 ? h('p', { class: 'sim-muted', text: '…and ' + (v.errors.length - 6) + ' more' }) : null), sets]);
        }
        /** Does Pro Team b match the search text? Every word must hit the team name or one of its Pokemon (spaces, dashes and case are ignored). */
        proMatches(b, q) {
            const n = (x) => String(x == null ? '' : x).toLowerCase().replace(/[^a-z0-9]/g, '');
            const words = String(q || '').toLowerCase().split(/\s+/).map(n).filter(Boolean); if (!words.length) return true;
            const hay = [n(b.name)].concat(this.proMembers(b).flatMap((x) => [n(x.species), n(this.displaySpeciesName(x.species))]));
            return words.every((w) => hay.some((x) => x.includes(w)));
        }
        /** Searchable Pro Teams list: every row shows the whole team (sprites + names), so you can see it while you search. */
        pagerBar(page, total, pageSize, onPage, label) {
            const h = this.h.bind(this);
            const pages = Math.max(1, Math.ceil(total / pageSize));
            if (total <= pageSize) return null;
            const cur = Math.max(0, Math.min(page || 0, pages - 1));
            const start = cur * pageSize + 1;
            const end = Math.min(total, (cur + 1) * pageSize);
            return h('div', { class: 'sim-pager', role: 'navigation', 'aria-label': label || 'Pagination' }, [
                this.btn('Prev', () => onPage(Math.max(0, cur - 1)), { class: 'sim-btn sim-pill', disabled: cur <= 0, 'aria-label': (label || 'Page') + ' previous' }),
                h('span', { class: 'sim-muted', text: `Showing ${start}–${end} of ${total} (Page ${cur + 1} of ${pages})` }),
                this.btn('Next', () => onPage(Math.min(pages - 1, cur + 1)), { class: 'sim-btn sim-pill', disabled: cur >= pages - 1, 'aria-label': (label || 'Page') + ' next' })
            ]);
        }
        viewProPicker(i, paint) {
            const h = this.h.bind(this); const s = this.sel[i]; const PAGE_SIZE = 20;
            const search = h('input', { type: 'search', class: 'sim-input', placeholder: 'Search team name or Pokemon, e.g. rain, Garchomp', 'aria-label': 'Search Pro Teams' }); search.value = s.proq || '';
            const count = h('p', { class: 'sim-muted', 'aria-live': 'polite' });
            const list = h('div', { class: 'sim-pro-list', role: 'radiogroup', 'aria-label': 'Pro Teams', 'data-pro-list': String(i) });
            const pagerWrap = h('div', {});
            const rows = [];
            const fill = () => {
                list.textContent = ''; pagerWrap.textContent = ''; rows.length = 0; const q = s.proq || '';
                const matched = [];
                this.best.forEach((b, k) => { if (this.proMatches(b, q)) matched.push({ b, k }); });
                const pages = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
                s.proPage = Math.max(0, Math.min(s.proPage || 0, pages - 1));
                const slice = matched.slice(s.proPage * PAGE_SIZE, (s.proPage + 1) * PAGE_SIZE);
                slice.forEach(({ b, k }) => {
                    const validation = require_team().validateTeam(this.data, this.proSlotsFor(i, b), this.formatRules());
                    const members = this.proMembers(b);
                    const on = s.best === k; const rb = h('input', { type: 'radio', name: 'pro-team-' + i, value: String(k), checked: on, 'aria-label': b.name });
                    const row = h('label', { class: 'sim-pro-row' + (on ? ' selected' : '') + (validation.ok ? '' : ' illegal'), title: validation.ok ? '' : validation.errors.slice(0, 3).join('; '), 'data-pro-index': String(k) }, [rb,
                        h('div', { class: 'sim-pro-info' }, [h('strong', { class: 'sim-pro-name', text: b.name }), validation.ok ? null : h('span', { class: 'sim-tag', text: 'not legal' }), b.isPool ? h('span', { class: 'sim-tag', text: 'pool of ' + b.entry.pool.length }) : null,
                            h('div', { class: 'sim-pro-sprites', 'aria-hidden': 'true' }, members.map((x) => h('span', { class: 'sim-pro-mon' + (x.mustBring ? ' must' : ''), title: x.species + (x.mustBring ? ' (must bring)' : '') }, this.spriteImg(x.species, { loading: 'lazy' }, x.item)))),
                            h('div', { class: 'sim-muted sim-pro-names', text: members.map((x) => this.displaySpeciesName(x.species) + (x.mustBring ? ' (must bring)' : '')).join(', ') })])]);
                    rb.addEventListener('change', () => { if (!rb.checked) return; s.best = k; rows.forEach((r) => { r.el.className = r.el.className.replace(/ selected/g, '') + (r.k === k ? ' selected' : ''); }); paint(); this.say('Selected ' + b.name); });
                    rows.push({ el: row, k }); list.appendChild(row);
                });
                if (!matched.length) list.appendChild(h('p', { class: 'sim-muted sim-pro-empty', text: 'No Pro Teams match "' + q + '".' }));
                const pb = this.pagerBar(s.proPage, matched.length, PAGE_SIZE, (p) => { s.proPage = p; fill(); }, 'Pro Teams page');
                if (pb) pagerWrap.appendChild(pb);
                count.textContent = (q ? matched.length + ' of ' + this.best.length : this.best.length) + ' Pro Teams' + (q ? ' match' : '') + (pages > 1 ? ' · Page ' + (s.proPage + 1) + ' of ' + pages : '');
            };
            search.addEventListener('input', () => { s.proq = search.value; s.proPage = 0; fill(); });
            fill();
            return h('div', { class: 'sim-pro' }, [h('div', { class: 'sim-pro-bar' }, [search, this.btn('Randomize', () => this.randomPro(i), { 'aria-label': 'Pick a random Pro Team' })]), count, list, pagerWrap]);
        }
        /** Pick a random (legal, when there are legal ones) Pro Team for side i; clears the search so the pick is visible. */
        randomPro(i) {
            const s = this.sel[i]; if (!this.best.length) return;
            const legal = this.best.map((b, k) => (require_team().validateTeam(this.data, this.proSlotsFor(i, b), this.formatRules()).ok ? k : -1)).filter((k) => k >= 0); let pool = legal.length ? legal : this.best.map((b, k) => k);
            if (pool.length > 1) pool = pool.filter((k) => k !== s.best);
            s.best = pool[trueRandInt(pool.length, this.win)]; s.proq = ''; s.proPage = Math.floor(s.best / 20); s.mode = 'best';
            this.say('Randomized: ' + this.best[s.best].name); this.render();
        }
        async startWatch(setup) {
            const c0 = this.choice(this.watchAi[0]), c1 = this.choice(this.watchAi[1]);
            const agents = [c0.ai, c1.ai];
            const EngineMod = (typeof module === 'object' && module.exports) ? require('../engine.js') : (this.win.Sim && this.win.Sim.Engine) || globalThis.Sim.Engine;
            const PRNGMod = (typeof module === 'object' && module.exports) ? require('../prng.js') : (this.win.Sim && this.win.Sim.PRNG) || globalThis.Sim.PRNG;
            const botRng = new PRNGMod('watch:' + setup.seed);
            const bt = new EngineMod.Battle(this.env, this.data, { seed: setup.seed, rules: setup.rules || {}, teams: setup.teams });
            let guard = 0;
            while (!bt.ended && bt.pending && guard++ < 400) {
                const p = bt.pending;
                const waiting = p.sides.filter((s) => p.got[s] === undefined);
                if (!waiting.length) break;
                for (const s of waiting) {
                    const ai = agents[s];
                    let ch = ai && ai.choose ? ai.choose(bt, s, (n) => botRng.int(n)) : null;
                    if (ch && typeof ch.then === 'function') ch = await ch;
                    if (ch == null) ch = VM.randomAI.choose(bt, s, (n) => botRng.int(n));
                    const r = bt.choose(s, ch);
                    if (!r.ok) {
                        const fallback = VM.randomAI.choose(bt, s, (n) => botRng.int(n));
                        bt.choose(s, fallback);
                    }
                }
            }
            const replay = {
                version: VM.REPLAY_VERSION || 1,
                seed: setup.seed,
                rules: setup.rules || {},
                mode: 'ai',
                teams: setup.teams,
                choices: bt.choiceHistory,
                result: bt.ended ? { winner: bt.winner, turns: bt.turn } : null,
                unimplemented: bt.unimplemented
            };
            this.loadReplay(JSON.stringify(replay));
            this.toggleReplayPlay();
        }
        start() {
            this.errors = [];
            this.formatConfig.tera = !!this.tera;
            this.formatConfig.dynamax = !!this.dynamax;
            const teams = [0, 1].map((i) => this.teamFor(i));
            teams.forEach((t, i) => { if (!t.validation.ok) t.validation.errors.slice(0, 8).forEach((e) => this.errors.push((i === 0 ? 'Your team: ' : 'Opponent team: ') + e)); });
            if (this.errors.length) { this.say('Teams are not ready: ' + this.errors.length + ' problems.'); this.render(); return; }
            this.teamNames = [0, 1].map((i) => { const x = this.sel[i]; return x.mode === 'best' ? ((this.best[x.best] || {}).name || '') : x.mode === 'saved' ? ((this.saved[x.saved] || {}).name || 'Saved team') : x.mode === 'library' ? 'Library builds' : x.mode === 'paste' ? 'Pasted team' : 'Random team'; });
            if (this.mode === 'watch') {
                const c0 = this.choice(this.watchAi[0]), c1 = this.choice(this.watchAi[1]);
                const n0 = (this.teamNames[0] && this.teamNames[0] !== 'Random team') ? this.trainerName(this.teamNames[0]) : c0.name;
                const n1 = (this.teamNames[1] && this.teamNames[1] !== 'Random team') ? this.trainerName(this.teamNames[1]) : c1.name;
                const setup = { seed: this.seed, mode: 'watch', rules: this.formatRules(), teams: [{ name: n0 + ' (' + c0.name + ')', slots: teams[0].slots, trainer: this.trainerFor(0) }, { name: n1 + ' (' + c1.name + ')', slots: teams[1].slots, trainer: this.trainerFor(1) }] };
                if (this.coach) { this.coach.cancel(); this.coach = null; }
                this.say('Starting AI vs AI match…');
                this.startWatch(setup);
                return;
            }
            const setup = { seed: this.seed, mode: this.mode, rules: this.formatRules(), teams: [{ name: 'You', slots: teams[0].slots, trainer: this.trainerFor(0) }, { name: this.mode === 'hotseat' ? 'Player 2' : this.sel[1].mode === 'best' ? this.trainerName(this.best[this.sel[1].best] && this.best[this.sel[1].best].name) : 'Opponent', slots: teams[1].slots, trainer: this.trainerFor(1) }] };
            if (this.mode === 'hotseat') setup.teams[0].name = 'Player 1';
            this.session = new VM.Session(this.env, this.data, setup, { ai: this.agent(this.aiKind) }); this.session.onBot = () => this.afterChange(); this.draft = null; this.previewPick = []; this.pass = null; this.passed1 = false; this.lastLogLen = 0; this.flash = null;
            if (this.coach) { this.coach.cancel(); this.coach = null; }
            if (this.onStarted) this.onStarted();
            this.coachHintOpen = false;
            if (Coach && this.coachMode !== 'off' && !(this.ranked && this.coachMode === 'hint')) {
                const hybrid = this.ai && this.ai.isHybrid ? this.ai : null;
                const heur = (this.win && this.win.Sim && this.win.Sim.HeuristicAI) || (globalThis.Sim && globalThis.Sim.HeuristicAI) || (!hybrid ? this.ai : null);
                const cAi = this.coachEngine === 'heuristic' ? (heur || this.ai) : (hybrid || heur || this.ai);
                const oAi = this.mode === 'ai' ? this.agent(this.aiKind) : VM.randomAI;
                this.coach = new Coach({
                    env: this.env, data: this.data, setup, side: 0, mode: this.coachMode,
                    coachAi: cAi, fallbackAi: heur || cAi, oppAi: oAi,
                    coachName: this.coachEngine === 'heuristic' ? 'Heuristic AI' : (cAi && cAi.name) || 'Heuristic AI',
                    onUpdate: () => this.refreshCoachViews()
                });
                this.coach.startShadow();
            }
            this.afterChange();
        }


        // -------------------------------------------------------------- Quick Battle hand-off (home page -> simulator)
        /** Plain-JSON snapshot of the setup choices; the home page's Quick Battle stores it, boot.js restores it with applyQuick(). */
        exportQuick() {
            return {
                v: 1, battleType: this.battleType || 'doubles', seed: this.seed, mode: this.mode, aiKind: this.aiKind, tera: !!this.tera, dynamax: !!this.dynamax, formatId: this.formatId, formatConfig: this.formatRules(), coachMode: this.coachMode, coachEngine: this.coachEngine, trainers: this.trainerChoices().slice(),
                sel: this.sel.map((x, i) => ({
                    mode: x.mode, ids: x.ids.slice(), best: x.best, bestName: (this.best[x.best] || {}).name || '', saved: x.saved, savedName: (this.saved[x.saved] || {}).name || '',
                    paste: x.mode === 'paste' ? x.paste : '', random: x.mode === 'random' ? x.random : null, drawSeed: x.drawSeed
                }))
            };
        }
        /** Restores an exportQuick() snapshot (teams are matched by name first, so a changed list order cannot swap them). Returns false for anything unusable. */
        applyQuick(cfg) {
            if (!cfg || cfg.v !== 1 || !Array.isArray(cfg.sel) || cfg.sel.length !== 2) return false;
            this.setBattleType(cfg.battleType);
            if (typeof cfg.seed === 'string' && cfg.seed.trim()) this.seed = cfg.seed;
            if (['ai', 'random', 'hotseat', 'watch'].includes(cfg.mode)) this.mode = cfg.mode;
            if (this.aiChoices().some((c) => c.id === cfg.aiKind && c.id !== 'random')) this.aiKind = cfg.aiKind; else this.aiKind = 'heuristic';
            this.tera = !!cfg.tera;
            this.dynamax = !!cfg.dynamax;
            if (cfg.formatConfig && Array.isArray(cfg.formatConfig.availablePokemon)) {
                this.formatId = ['champions-doubles', 'anything-goes', 'custom'].includes(cfg.formatId) || String(cfg.formatId || '').startsWith('saved:')
                    ? cfg.formatId : 'custom';
                this.formatConfig = {
                    name: typeof cfg.formatConfig.formatName === 'string' ? cfg.formatConfig.formatName : 'Custom format',
                    tera: !!cfg.formatConfig.tera, dynamax: !!cfg.formatConfig.dynamax, itemClause: cfg.formatConfig.itemClause !== false, speciesClause: cfg.formatConfig.speciesClause !== false,
                    allowNonChampions: cfg.formatConfig.allowNonChampions === true,
                    availablePokemon: (cfg.formatConfig.allowNonChampions === true ? this.allPokemon : this.championsPokemon).filter((name) => cfg.formatConfig.availablePokemon.includes(name))
                };
                this.tera = this.formatConfig.tera;
                this.dynamax = this.formatConfig.dynamax;
            } else { this.formatConfig.tera = this.tera; this.formatConfig.dynamax = this.dynamax; }
            if (['silent', 'hint', 'off'].includes(cfg.coachMode)) this.coachMode = cfg.coachMode;
            if (['auto', 'heuristic'].includes(cfg.coachEngine)) this.coachEngine = cfg.coachEngine;
            if (Array.isArray(cfg.trainers)) this.trainers = [0, 1].map((i) => Data.trainerSlug(cfg.trainers[i]));
            cfg.sel.forEach((c, i) => {
                const x = this.sel[i]; if (!c || !['best', 'library', 'saved', 'paste', 'random'].includes(c.mode)) return;
                x.mode = c.mode;
                let k = c.bestName ? this.best.findIndex((b) => b.name === c.bestName) : -1; if (k < 0 && Number.isInteger(c.best) && this.best[c.best]) k = c.best; x.best = Math.max(0, k);
                let m = c.savedName ? this.saved.findIndex((b) => b.name === c.savedName) : -1; if (m < 0 && Number.isInteger(c.saved) && this.saved[c.saved]) m = c.saved; x.saved = Math.max(0, m);
                x.ids = Array.isArray(c.ids) ? c.ids.map(String).slice(0, 6) : []; x.paste = typeof c.paste === 'string' ? c.paste : ''; x.random = Array.isArray(c.random) ? c.random : null;
                x.proPage = Math.floor(x.best / 20);
                if (typeof c.drawSeed === 'string') x.drawSeed = c.drawSeed;
            });
            return true;
        }


        // -------------------------------------------------------------- batch simulation (AI vs AI)
        teamLabel(i) { const x = this.sel[i]; return x.mode === 'best' ? ((this.best[x.best] || {}).name || 'Pro Team') : x.mode === 'saved' ? ((this.saved[x.saved] || {}).name || 'Saved team') : x.mode === 'library' ? 'Library builds' : x.mode === 'paste' ? 'Pasted team' : 'Random team'; }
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
        viewBatch() { const el = this.h('section', { class: 'sim-card sim-batch-card', 'aria-label': 'Batch simulation' }); this.batchEl = el; this.fillBatch(el); return el; }
        renderBatch() { if (this.batchEl) this.fillBatch(this.batchEl); }
        fillBatch(el) {
            const h = this.h.bind(this); const b = this.batch; el.textContent = '';
            const nIn = h('input', { type: 'number', class: 'sim-input', min: 1, step: 1, value: b.n, 'aria-label': 'Number of matches', disabled: b.running });
            nIn.addEventListener('input', () => { const v = Math.floor(Number(nIn.value)); b.n = v >= 1 ? v : 1; });
            const rnd = h('input', { type: 'checkbox', checked: b.randomSeeds, disabled: b.running }); rnd.addEventListener('change', () => { b.randomSeeds = rnd.checked; });
            const oppSearch = h('input', { type: 'search', class: 'sim-input', placeholder: 'Search opponent teams by player or event', 'aria-label': 'Search opponent teams', disabled: b.running });
            oppSearch.value = b.oppSelectQuery || '';
            const oppSel = h('select', { class: 'sim-input', 'aria-label': 'Opponent Pro Teams', disabled: b.running });
            const oppCount = h('span', { class: 'sim-muted', 'aria-live': 'polite' });
            const fillOppOptions = () => {
                const query = String(b.oppSelectQuery || '').trim().toLowerCase();
                const matches = this.best.map((team, idx) => ({ team, idx })).filter(({ team }) =>
                    !query || team.name.toLowerCase().includes(query) || this.trainerName(team.name).toLowerCase().includes(query));
                const visible = query ? matches : matches.slice(0, 50);
                if (b.opp !== 'all' && !visible.some((x) => String(x.idx) === String(b.opp))) {
                    const selected = this.best[Number(b.opp)];
                    if (selected) visible.unshift({ team: selected, idx: Number(b.opp) });
                }
                oppSel.textContent = '';
                oppSel.appendChild(h('option', { value: 'all', text: 'All Pro Teams (matches split evenly)' }));
                visible.forEach(({ team, idx }) => oppSel.appendChild(h('option', { value: String(idx), text: team.name })));
                oppSel.value = String(b.opp);
                oppCount.textContent = query ? `${matches.length} matching Pro Teams` : `Showing ${visible.length} of ${this.best.length} Pro Teams; search to find others`;
            };
            oppSearch.addEventListener('input', () => { b.oppSelectQuery = oppSearch.value; fillOppOptions(); });
            oppSel.addEventListener('change', () => { b.opp = oppSel.value; });
            fillOppOptions();
            const oppField = h('label', { class: 'sim-field' }, [
                'Opponents ',
                oppSearch,
                oppSel,
                oppCount
            ]);
            const go = b.running ? this.btn('Stop', () => this.cancelBatch()) : this.btn('Run simulation', () => this.startBatch(), { class: 'sim-btn primary', disabled: !this.ai || !this.best.length });
            const kids = [h('h3', { text: 'Batch simulation (AI vs AI)' }),
                h('p', { class: 'sim-muted', text: 'Your team (chosen above) plays the Pro Teams, with the AI you pick for each side. The Hybrid AI thinks for about 0.2 s per turn and its games do not repeat exactly from a seed. Sides alternate between matches so neither team gets a seat advantage. Results use the seed above and the Terastallization setting.' }),
                h('div', { class: 'sim-rules' }, [h('label', { class: 'sim-field' }, ['Matches ', nIn]), h('label', { class: 'sim-check' }, [rnd, ' New random seed every battle']), oppField].concat([0, 1].map((k) => {
                    const label = k ? 'Opponent AI' : 'Your team AI';
                    const s = h('select', { class: 'sim-input', 'aria-label': label, disabled: b.running }, this.aiChoices().map((c) => h('option', { value: c.id, text: c.name })));
                    s.value = this.choice(this.sideAI[k]).id; s.addEventListener('change', () => { this.sideAI[k] = s.value; });
                    return h('label', { class: 'sim-field' }, [label + ' ', s]);
                }), [go]))];
            if (!this.ai) kids.push(h('p', { class: 'sim-error', role: 'alert', text: 'No AI is loaded on this page.' }));
            else if (!this.best.length) kids.push(h('p', { class: 'sim-muted', text: 'No Pro Teams are available to play against.' }));
            if (b.error) kids.push(h('p', { class: 'sim-error', role: 'alert', text: b.error }));
            if (b.run) kids.push(this.viewBatchResults(b));
            el.appendChild(h('div', {}, kids));
        }
        sortRows(list, sortObj, getters) {
            const g = getters[sortObj.key] || Object.values(getters)[0];
            const dir = sortObj.dir || -1;
            return list.slice().sort((a, c) => {
                const av = g(a), cv = g(c);
                if (typeof av === 'string' || typeof cv === 'string') return dir * String(av).localeCompare(String(cv));
                return dir * ((av || 0) - (cv || 0));
            });
        }
        sortHead(label, sortObj, key, onSort) {
            const h = this.h.bind(this);
            const active = sortObj.key === key;
            const arrow = active ? (sortObj.dir > 0 ? ' \u25B2' : ' \u25BC') : ' \u2195';
            return h('th', { scope: 'col', 'aria-sort': active ? (sortObj.dir > 0 ? 'ascending' : 'descending') : 'none' },
                h('button', {
                    type: 'button',
                    class: 'sim-sort-btn' + (active ? ' on' : ''),
                    text: label + arrow,
                    on: {
                        click: () => {
                            if (sortObj.key === key) sortObj.dir = -sortObj.dir;
                            else { sortObj.key = key; sortObj.dir = key === 'name' || key === 'opponent' || key === 'index' ? 1 : -1; }
                            if (onSort) onSort(); else this.renderBatch();
                        }
                    }
                })
            );
        }
        kpiCard(label, value, sub, tone) {
            const h = this.h.bind(this);
            return h('div', { class: 'sim-kpi' + (tone ? ' ' + tone : '') }, [
                h('span', { class: 'sim-kpi-lbl', text: label }),
                h('strong', { class: 'sim-kpi-val', text: value }),
                sub ? h('span', { class: 'sim-kpi-sub', text: sub }) : null
            ]);
        }
        stackedBar(wins, losses, ties, total, title) {
            const h = this.h.bind(this);
            const ok = Math.max(1, total || (wins + losses + ties));
            const wp = (wins / ok * 100), lp = (losses / ok * 100), tp = Math.max(0, 100 - wp - lp);
            return h('div', { class: 'sim-stacked', title: title || '', 'aria-hidden': 'true' }, [
                wp > 0 ? h('span', { class: 'sim-seg-win', style: 'width:' + wp.toFixed(1) + '%' }) : null,
                tp > 0 ? h('span', { class: 'sim-seg-tie', style: 'width:' + tp.toFixed(1) + '%' }) : null,
                lp > 0 ? h('span', { class: 'sim-seg-loss', style: 'width:' + lp.toFixed(1) + '%' }) : null
            ]);
        }
        viewBatchResults(b) {
            const h = this.h.bind(this); const sm = b.run.summary(); const ov = sm.overall;
            const pct = (x) => (x * 100).toFixed(1) + '%';
            const signed = (v) => (v > 0 ? '+' : '') + Math.round(v) + '%';
            const okTotal = Math.max(0, ov.played - ov.errors);

            const OPP_PAGE_SIZE = 20;
            const oppGetters = {
                name: (r) => r.name, played: (r) => r.played, wins: (r) => r.wins, losses: (r) => r.losses, ties: (r) => r.ties,
                winRate: (r) => r.winRate, avgTurns: (r) => r.avgTurns, maxTurns: (r) => r.maxTurns, avgKos: (r) => r.avgKos, dmgDiff: (r) => r.dmgDiff, avgRemain: (r) => r.avgRemain
            };
            const oppQ = (b.oppQuery || '').trim().toLowerCase();
            const filteredOppRows = oppQ ? sm.rows.filter((r) => r.name.toLowerCase().includes(oppQ)) : sm.rows;
            const sortedRows = this.sortRows(filteredOppRows, b.oppSort, oppGetters);
            const oppPages = Math.max(1, Math.ceil(sortedRows.length / OPP_PAGE_SIZE));
            b.oppPage = Math.max(0, Math.min(b.oppPage || 0, oppPages - 1));
            const pagedOppRows = sortedRows.slice(b.oppPage * OPP_PAGE_SIZE, (b.oppPage + 1) * OPP_PAGE_SIZE);
            const oppSearch = sm.rows.length > 5 ? h('input', { type: 'search', class: 'sim-input sim-opp-search', placeholder: 'Filter opponents...', 'aria-label': 'Filter opponent results', value: b.oppQuery || '' }) : null;
            if (oppSearch) {
                oppSearch.value = b.oppQuery || '';
                oppSearch.addEventListener('input', () => { b.oppQuery = oppSearch.value; b.oppPage = 0; this.renderBatch(); });
            }
            const oppPager = this.pagerBar(b.oppPage, sortedRows.length, OPP_PAGE_SIZE, (p) => { b.oppPage = p; this.renderBatch(); }, 'Opponent results page');

            const row = (r, cls) => h('tr', { class: cls || '' }, [
                h('th', { scope: 'row', text: r.name }),
                h('td', { text: r.played }),
                h('td', { class: 'num-win', text: r.wins }),
                h('td', { class: 'num-loss', text: r.losses }),
                h('td', { text: r.ties }),
                h('td', {}, h('div', { class: 'sim-wr-cell' }, [
                    h('span', { text: pct(r.winRate) }),
                    this.stackedBar(r.wins, r.losses, r.ties, r.played - r.errors, `${r.wins}W / ${r.losses}L / ${r.ties}T`)
                ])),
                h('td', { text: r.avgTurns.toFixed(1) }),
                h('td', { text: (r.minTurns || 0) + '–' + (r.maxTurns || 0) }),
                h('td', { text: (r.avgKos || 0).toFixed(2) }),
                h('td', { class: r.dmgDiff >= 0 ? 'num-win' : 'num-loss', text: signed(r.dmgDiff || 0) }),
                h('td', { text: (r.avgRemain || 0).toFixed(2) })
            ]);
            const head = h('tr', {}, [
                this.sortHead('Opponent', b.oppSort, 'name'),
                this.sortHead('Played', b.oppSort, 'played'),
                this.sortHead('Won', b.oppSort, 'wins'),
                this.sortHead('Lost', b.oppSort, 'losses'),
                this.sortHead('Tied', b.oppSort, 'ties'),
                this.sortHead('Win rate', b.oppSort, 'winRate'),
                this.sortHead('Avg turns', b.oppSort, 'avgTurns'),
                this.sortHead('Turn range', b.oppSort, 'maxTurns'),
                this.sortHead('Avg KOs', b.oppSort, 'avgKos'),
                this.sortHead('Dmg diff', b.oppSort, 'dmgDiff'),
                this.sortHead('Survivors', b.oppSort, 'avgRemain')
            ]);

            const status = h('p', { role: 'status', 'aria-live': 'polite', class: sm.finished ? 'sim-ok' : 'sim-muted', text: (sm.finished ? 'Finished: ' : 'Running: ') + sm.done + ' / ' + sm.total + ' matches. ' + b.label + (sm.finished ? ' won ' + pct(ov.winRate) + ' of its matches.' : '') });
            const prog = h('progress', { max: sm.total, value: sm.done, 'aria-label': 'Batch progress' });
            const now = b.usesHybrid && b.base ? this.ai.stats : null;
            const used = now ? 'Hybrid move turns: ' + (now.searched - b.base.searched) + ' decided by the Hybrid AI, ' + (now.fallback - b.base.fallback) + ' handed to the Heuristic AI.' : '';

            // KPI Cards
            const s0 = sm.seats[0] || { winRate: 0, wins: 0, played: 0 }, s1 = sm.seats[1] || { winRate: 0, wins: 0, played: 0 };
            const kpis = h('div', { class: 'sim-kpis' }, [
                this.kpiCard('Overall Win Rate', pct(ov.winRate), `${ov.wins}W – ${ov.losses}L – ${ov.ties}T · 95% CI [${pct(ov.ciLow)}, ${pct(ov.ciHigh)}]`, ov.winRate >= 0.55 ? 'up' : ov.winRate <= 0.45 ? 'down' : ''),
                this.kpiCard('Turn Pace', ov.avgTurns.toFixed(1) + ' avg', `Median ${ov.medianTurns} · Range ${ov.minTurns}–${ov.maxTurns} turns`),
                this.kpiCard('Seat Fairness', `${pct(s0.winRate)} / ${pct(s1.winRate)}`, `Side 1 (${s0.wins}/${s0.played}) vs Side 2 (${s1.wins}/${s1.played})`),
                this.kpiCard('Damage Exchange', signed(ov.dmgDiff), `${Math.round(ov.avgDealt)}% dealt vs ${Math.round(ov.avgTaken)}% taken / game`, ov.dmgDiff >= 0 ? 'up' : 'down'),
                this.kpiCard('Avg Survivors & KOs', (ov.avgRemain || 0).toFixed(2) + ' left', `${(ov.avgKos || 0).toFixed(2)} KOs per game`)
            ]);

            // Outcome split + CI graph & Visual Graphs grid
            const splitBar = h('div', { class: 'sim-outcome-panel' }, [
                h('div', { class: 'sim-outcome-head' }, [
                    h('strong', { text: 'Outcome Distribution (' + okTotal + ' completed)' }),
                    h('span', { class: 'sim-muted', text: `Win ${pct(okTotal ? ov.wins / okTotal : 0)} · Loss ${pct(okTotal ? ov.losses / okTotal : 0)} · Tie ${pct(okTotal ? ov.ties / okTotal : 0)}` })
                ]),
                this.stackedBar(ov.wins, ov.losses, ov.ties, okTotal),
                h('div', { class: 'sim-legend' }, [
                    h('span', { class: 'sim-leg sim-leg-win', text: 'Wins (' + ov.wins + ')' }),
                    h('span', { class: 'sim-leg sim-leg-tie', text: 'Ties (' + ov.ties + ')' }),
                    h('span', { class: 'sim-leg sim-leg-loss', text: 'Losses (' + ov.losses + ')' })
                ])
            ]);

            const maxBucket = Math.max(1, ...sm.turnBuckets.map((tb) => tb.total));
            const turnGraph = h('figure', { class: 'sim-chart sim-graph-card' }, [
                h('figcaption', { text: 'Match Length Histogram (Turns)' }),
                h('div', { class: 'sim-hist' }, sm.turnBuckets.map((tb) => {
                    const hTot = (tb.total / maxBucket) * 100;
                    const hWin = tb.total ? (tb.wins / tb.total) * 100 : 0;
                    const hTie = tb.total ? (tb.ties / tb.total) * 100 : 0;
                    const hLoss = Math.max(0, 100 - hWin - hTie);
                    return h('div', { class: 'sim-hist-col', title: `${tb.label} turns: ${tb.wins}W / ${tb.losses}L / ${tb.ties}T (${tb.total})` }, [
                        h('span', { class: 'sim-hist-num', text: tb.total }),
                        h('div', { class: 'sim-hist-well' }, h('div', { class: 'sim-hist-stack', style: 'height:' + hTot.toFixed(1) + '%' }, [
                            hLoss > 0 ? h('span', { class: 'sim-seg-loss', style: 'height:' + hLoss.toFixed(1) + '%' }) : null,
                            hTie > 0 ? h('span', { class: 'sim-seg-tie', style: 'height:' + hTie.toFixed(1) + '%' }) : null,
                            hWin > 0 ? h('span', { class: 'sim-seg-win', style: 'height:' + hWin.toFixed(1) + '%' }) : null
                        ])),
                        h('span', { class: 'sim-hist-lbl', text: tb.label })
                    ]);
                }))
            ]);

            const oppGraph = h('figure', { class: 'sim-chart sim-graph-card' }, [
                h('figcaption', { text: 'Win Rate & Breakdown by Opponent' + (sortedRows.length > 12 ? ' (Top 12 shown)' : '') }),
                h('div', { class: 'sim-opp-bars' }, sortedRows.slice(0, 12).map((r) => h('div', { class: 'sim-chart-row' }, [
                    h('span', { class: 'sim-chart-name', title: r.name, text: r.name }),
                    this.stackedBar(r.wins, r.losses, r.ties, Math.max(1, r.played - r.errors), `${r.name}: ${r.wins}W-${r.losses}L`),
                    h('span', { class: 'sim-chart-val', text: pct(r.winRate) + ` (${r.wins}/${r.played})` })
                ])))
            ]);

            const topGraphs = h('div', { class: 'sim-charts sim-graphs-top' }, [oppGraph, turnGraph]);

            // Match history filter + sortable paginated table
            const MATCH_PAGE_SIZE = 25;
            const matchGetters = {
                index: (m) => m.index,
                opponent: (m) => m.opponent,
                ourSide: (m) => m.ourSide,
                outcome: (m) => (m.outcome === 'win' ? 3 : m.outcome === 'tie' ? 2 : m.outcome === 'loss' ? 1 : 0),
                turns: (m) => m.turns,
                ourDealt: (m) => m.ourDealt || 0,
                remain: (m) => (m.remain ? m.remain[0] - m.remain[1] : 0)
            };
            const filteredMatches = b.run.matches.filter((m) => b.matchFilter === 'all' || m.outcome === b.matchFilter);
            const sortedMatches = this.sortRows(filteredMatches, b.matchSort, matchGetters);
            const matchPages = Math.max(1, Math.ceil(sortedMatches.length / MATCH_PAGE_SIZE));
            b.matchPage = Math.max(0, Math.min(b.matchPage || 0, matchPages - 1));
            const pagedMatches = sortedMatches.slice(b.matchPage * MATCH_PAGE_SIZE, (b.matchPage + 1) * MATCH_PAGE_SIZE);
            const filterBar = h('div', { class: 'sim-match-controls' }, [
                h('div', { class: 'sim-filter-pills' }, [['all', 'All (' + b.run.matches.length + ')'], ['win', 'Wins'], ['loss', 'Losses'], ['tie', 'Ties']].map(([k, lbl]) =>
                    h('button', { type: 'button', class: 'sim-btn sim-pill' + (b.matchFilter === k ? ' sel' : ''), text: lbl, on: { click: () => { b.matchFilter = k; b.matchPage = 0; this.renderBatch(); } } })
                )),
                h('span', { class: 'sim-muted', text: `Showing ${pagedMatches.length} of ${sortedMatches.length} matching (${b.run.matches.length} logged)` })
            ]);
            const matchRows = pagedMatches.map((m) => h('tr', {}, [
                h('td', { text: '#' + (m.index + 1) }),
                h('th', { scope: 'row', text: m.opponent }),
                h('td', { text: 'Side ' + (m.ourSide + 1) }),
                h('td', {}, h('span', { class: 'sim-badge-res res-' + m.outcome, text: m.error ? 'error' : m.outcome.toUpperCase() })),
                h('td', { text: m.turns }),
                h('td', { text: (m.ourLeads || []).join(' + ') || '—' }),
                h('td', { text: (m.ourDealt || 0) + '% / ' + (m.oppDealt || 0) + '%' }),
                h('td', { text: m.remain ? (m.remain[0] + ' – ' + m.remain[1]) : '—' }),
                h('td', { class: 'sim-seed-cell', text: m.seed })
            ]));
            const matchPager = this.pagerBar(b.matchPage, sortedMatches.length, MATCH_PAGE_SIZE, (p) => { b.matchPage = p; this.renderBatch(); }, 'Match history page');
            const matchTable = h('table', { class: 'sim-table sim-match-table' }, [
                h('thead', {}, h('tr', {}, [
                    this.sortHead('#', b.matchSort, 'index'),
                    this.sortHead('Opponent', b.matchSort, 'opponent'),
                    this.sortHead('Seat', b.matchSort, 'ourSide'),
                    this.sortHead('Result', b.matchSort, 'outcome'),
                    this.sortHead('Turns', b.matchSort, 'turns'),
                    h('th', { scope: 'col', text: 'Your leads' }),
                    this.sortHead('Dealt / Opp', b.matchSort, 'ourDealt'),
                    this.sortHead('Alive (Y–O)', b.matchSort, 'remain'),
                    h('th', { scope: 'col', text: 'Seed' })
                ])),
                h('tbody', {}, matchRows)
            ]);

            return h('div', { class: 'sim-batch-results' }, [
                status,
                h('p', { class: 'sim-muted', text: b.matchup + '. ' + used }),
                sm.finished ? null : prog,
                kpis,
                splitBar,
                topGraphs,
                oppSearch ? h('div', { class: 'sim-match-controls' }, [oppSearch, h('span', { class: 'sim-muted', text: `${sortedRows.length} opponent(s)` })]) : null,
                h('div', { class: 'sim-table-wrap' }, h('table', { class: 'sim-table' }, [
                    h('caption', { class: 'sim-muted', text: b.label + ' - ' + (b.run.opps.length > 1 ? 'Pro Teams results (click any column header to sort)' : b.run.opps[0].name) }),
                    h('thead', {}, head),
                    h('tbody', {}, pagedOppRows.map((r) => row(r)).concat(sm.rows.length > 1 ? [row(ov, 'sim-total')] : []))
                ])),
                oppPager,
                b.skipped ? h('p', { class: 'sim-muted', text: b.skipped + ' Pro Team(s) skipped because they are not legal.' }) : null,
                sm.overall.errors ? h('p', { class: 'sim-error', role: 'alert', text: sm.overall.errors + ' match(es) failed and are not counted. First error: ' + sm.firstError }) : null,
                this.viewBatchStats(b),
                (() => {
                    const d = h('details', { open: b.listOpen }, [
                        h('summary', { text: 'Every match (sortable & filterable, first 300)' }),
                        filterBar,
                        h('div', { class: 'sim-table-wrap' }, matchTable),
                        matchPager
                    ]);
                    d.addEventListener('toggle', () => { b.listOpen = !!d.open; });
                    return d;
                })()
            ]);
        }
        chart(title, items, fmt, max, sortDir, colorCls) {
            const h = this.h.bind(this);
            const sorted = items.slice().sort((a, c) => (sortDir || -1) * (a.value - c.value));
            const top = max || Math.max(1e-9, ...sorted.map((x) => Math.abs(x.value)));
            return h('figure', { class: 'sim-chart sim-graph-card' }, [h('figcaption', { text: title })].concat(sorted.map((x) => h('div', { class: 'sim-chart-row' }, [
                h('span', { class: 'sim-chart-name', title: x.name, text: x.name }),
                h('span', { class: 'sim-chart-track', 'aria-hidden': 'true' }, h('span', { class: 'sim-bar-fill' + (colorCls ? ' ' + colorCls : ''), style: 'width:' + Math.min(100, Math.max(0, Math.abs(x.value) / top * 100)).toFixed(1) + '%' })),
                h('span', { class: 'sim-chart-val', text: fmt(x) })
            ]))));
        }
        viewBatchStats(b) {
            const h = this.h.bind(this); const all = b.run.teamStats; const ts = all[b.statsTeam] || all[0];
            if (!ts.games) return null;
            const selItems = all.length <= 30
                ? all.map((t, k) => ({ t, k }))
                : all.map((t, k) => ({ t, k }))
                    .sort((a, c) => (a.k === 0 ? -1 : c.k === 0 ? 1 : (c.t.games - a.t.games)))
                    .slice(0, 30);
            const curIdx = all.indexOf(ts);
            if (curIdx >= 0 && !selItems.some((x) => x.k === curIdx)) selItems.push({ t: ts, k: curIdx });
            const sel = h('select', { class: 'sim-input', 'aria-label': 'Statistics for team' }, selItems.map(({ t, k }) => h('option', { value: String(k), text: t.name })));
            sel.value = String(curIdx); sel.addEventListener('change', () => { b.statsTeam = +sel.value; this.renderBatch(); });
            const pct = (v) => Math.round(v * 100) + '%';
            const monRows = ts.mons.map((m) => {
                const br = m.brought || 0, survived = Math.max(0, br - (m.fainted || 0));
                const avgDealt = br ? m.dealt / br : 0, avgTaken = br ? m.taken / br : 0;
                return Object.assign({
                    broughtRate: br / ts.games,
                    ledRate: m.led / ts.games,
                    benchRate: m.benched / ts.games,
                    winRate: br ? m.wins / br : 0,
                    leadWinRate: m.led ? (m.leadWins || 0) / m.led : 0,
                    avgDealt, avgTaken, dmgDiff: avgDealt - avgTaken,
                    avgKos: br ? m.kos / br : 0,
                    survRate: br ? survived / br : 0,
                    megaRate: br ? (m.megas || 0) / br : 0,
                    teraRate: br ? (m.teras || 0) / br : 0
                }, m);
            });
            const monGetters = {
                name: (m) => m.name, brought: (m) => m.broughtRate, led: (m) => m.ledRate, benched: (m) => m.benchRate,
                winRate: (m) => m.winRate, leadWinRate: (m) => m.leadWinRate, dealt: (m) => m.avgDealt, taken: (m) => m.avgTaken,
                dmgDiff: (m) => m.dmgDiff, kos: (m) => m.avgKos, survRate: (m) => m.survRate
            };
            const sortedMons = this.sortRows(monRows, b.monSort, monGetters);
            const monTable = h('div', { class: 'sim-table-wrap' }, h('table', { class: 'sim-table' }, [
                h('caption', { class: 'sim-muted', text: 'Per-Pokémon breakdown (click any header to sort)' }),
                h('thead', {}, h('tr', {}, [
                    this.sortHead('Pokémon', b.monSort, 'name'),
                    this.sortHead('Brought', b.monSort, 'brought'),
                    this.sortHead('Led', b.monSort, 'led'),
                    this.sortHead('Benched', b.monSort, 'benched'),
                    this.sortHead('Win %', b.monSort, 'winRate'),
                    this.sortHead('Lead Win %', b.monSort, 'leadWinRate'),
                    this.sortHead('Dealt / gm', b.monSort, 'dealt'),
                    this.sortHead('Taken / gm', b.monSort, 'taken'),
                    this.sortHead('Net Dmg', b.monSort, 'dmgDiff'),
                    this.sortHead('Avg KOs', b.monSort, 'kos'),
                    this.sortHead('Survive %', b.monSort, 'survRate')
                ])),
                h('tbody', {}, sortedMons.map((m) => h('tr', {}, [
                    h('th', { scope: 'row', text: m.name + (m.megas ? ' (M)' : m.teras ? ' (T)' : '') }),
                    h('td', { text: pct(m.broughtRate) + ' (' + m.brought + ')' }),
                    h('td', { text: pct(m.ledRate) + ' (' + m.led + ')' }),
                    h('td', { text: pct(m.benchRate) + ' (' + m.benched + ')' }),
                    h('td', { text: m.brought ? pct(m.winRate) : '—' }),
                    h('td', { text: m.led ? pct(m.leadWinRate) : '—' }),
                    h('td', { text: m.brought ? Math.round(m.avgDealt) + '%' : '—' }),
                    h('td', { text: m.brought ? Math.round(m.avgTaken) + '%' : '—' }),
                    h('td', { class: m.dmgDiff >= 0 ? 'num-win' : 'num-loss', text: m.brought ? ((m.dmgDiff > 0 ? '+' : '') + Math.round(m.dmgDiff) + '%') : '—' }),
                    h('td', { text: m.brought ? m.avgKos.toFixed(2) : '—' }),
                    h('td', { text: m.brought ? pct(m.survRate) : '—' })
                ])))
            ]));

            const pairList = Object.values(ts.pairs).map((p) => Object.assign({ winRate: p.games ? p.wins / p.games : 0, pickRate: p.games / ts.games }, p));
            const sortedPairs = this.sortRows(pairList, b.pairSort, { name: (p) => p.name, games: (p) => p.games, winRate: (p) => p.winRate }).slice(0, 6);
            const pairChart = h('figure', { class: 'sim-chart sim-graph-card' }, [
                h('div', { class: 'sim-chart-head' }, [
                    h('figcaption', { text: 'Lead Pairs' }),
                    h('div', { class: 'sim-mini-sort' }, [
                        h('button', { type: 'button', class: 'sim-btn sim-pill' + (b.pairSort.key === 'games' ? ' sel' : ''), text: 'Most picked', on: { click: () => { b.pairSort = { key: 'games', dir: -1 }; this.renderBatch(); } } }),
                        h('button', { type: 'button', class: 'sim-btn sim-pill' + (b.pairSort.key === 'winRate' ? ' sel' : ''), text: 'Best win%', on: { click: () => { b.pairSort = { key: 'winRate', dir: -1 }; this.renderBatch(); } } })
                    ])
                ])
            ].concat(sortedPairs.map((p) => h('div', { class: 'sim-chart-row' }, [
                h('span', { class: 'sim-chart-name', title: p.name, text: p.name }),
                this.stackedBar(p.wins, p.games - p.wins, 0, Math.max(1, p.games), `${p.wins}W / ${p.games - p.wins}L`),
                h('span', { class: 'sim-chart-val', text: `${pct(p.pickRate)} · ${pct(p.winRate)} W` })
            ]))));

            const items = (value, extra) => monRows.map((m) => Object.assign({ name: m.name, value: value(m), m }, extra));
            const count = (k) => (x) => pct(x.value) + ' (' + x.m[k] + ')';
            const metricSel = h('select', { class: 'sim-input', 'aria-label': 'Pokémon chart metric' }, [
                ['dealt', 'Avg damage dealt'], ['taken', 'Avg damage taken'], ['kos', 'Avg KOs'],
                ['winRate', 'Win rate when brought'], ['led', 'Led the match'], ['brought', 'Brought to battle'], ['survRate', 'Survival rate']
            ].map(([val, lbl]) => h('option', { value: val, text: lbl })));
            metricSel.value = b.chartMetric || 'dealt';
            metricSel.addEventListener('change', () => { b.chartMetric = metricSel.value; this.renderBatch(); });

            const chartSpecs = {
                dealt: { title: 'Avg Damage Dealt', list: items((m) => m.avgDealt), fmt: (x) => (x.m.brought ? Math.round(x.value) + '%' : 'never brought'), max: null, cls: '' },
                taken: { title: 'Avg Damage Taken', list: items((m) => m.avgTaken), fmt: (x) => (x.m.brought ? Math.round(x.value) + '%' : 'never brought'), max: null, cls: 'loss' },
                kos: { title: 'Avg KOs', list: items((m) => m.avgKos), fmt: (x) => (x.m.brought ? x.value.toFixed(2) : 'never brought'), max: null, cls: '' },
                winRate: { title: 'Win Rate When Brought', list: items((m) => m.winRate), fmt: (x) => (x.m.brought ? pct(x.value) : 'never brought'), max: 1, cls: 'win' },
                led: { title: 'Led the Match', list: items((m) => m.ledRate), fmt: count('led'), max: 1, cls: '' },
                brought: { title: 'Brought to Battle', list: items((m) => m.broughtRate), fmt: count('brought'), max: 1, cls: '' },
                survRate: { title: 'Survival Rate', list: items((m) => m.survRate), fmt: (x) => (x.m.brought ? pct(x.value) : 'never brought'), max: 1, cls: 'win' }
            };
            const activeSpec = chartSpecs[b.chartMetric] || chartSpecs.dealt;
            const customBar = this.chart(activeSpec.title, activeSpec.list, activeSpec.fmt, activeSpec.max, -1, activeSpec.cls);

            return h('div', { class: 'sim-stats' }, [
                h('div', { class: 'sim-stats-toolbar' }, [
                    h('h4', { text: 'Team analytics' }),
                    h('label', { class: 'sim-field' }, ['Team ', sel]),
                    h('label', { class: 'sim-field' }, ['Highlight graph ', metricSel])
                ]),
                h('p', { class: 'sim-muted', text: `${ts.games} games · ${pct(ts.wins / Math.max(1, ts.games))} win rate · Mega rate ${pct((ts.megaUsed || 0) / Math.max(1, ts.games))} · Tera rate ${pct((ts.teraUsed || 0) / Math.max(1, ts.games))}. Damage is in % of target max HP per game brought.` }),
                monTable,
                h('div', { class: 'sim-charts' }, [
                    pairChart,
                    customBar,
                    this.chart('Avg damage dealt', items((m) => m.avgDealt), (x) => (x.m.brought ? Math.round(x.value) + '%' : 'never brought')),
                    this.chart('Avg damage taken', items((m) => m.avgTaken), (x) => (x.m.brought ? Math.round(x.value) + '%' : 'never brought'), null, -1, 'loss'),
                    this.chart('Avg KOs', items((m) => m.avgKos), (x) => (x.m.brought ? x.value.toFixed(2) : 'never brought')),
                    this.chart('Win rate when brought', items((m) => m.winRate), (x) => (x.m.brought ? pct(x.value) : 'never brought'), 1, -1, 'win')
                ])
            ]);
        }
        startBatch() {
            const b = this.batch; b.error = '';
            if (!this.ai) { b.error = 'The Heuristic AI is not loaded.'; this.renderBatch(); return; }
            const t = this.teamFor(0);
            if (!t.validation.ok) { b.error = 'Your team is not ready: ' + t.validation.errors.slice(0, 3).join('; '); this.renderBatch(); return; }
            const all = b.opp === 'all' ? this.best : [this.best[+b.opp]].filter(Boolean);
            const legal = all.map((x) => ({ name: x.name, slots: this.proSlotsFor(1, x) })).filter((x) => require_team().validateTeam(this.data, x.slots, this.formatRules()).ok);
            if (!legal.length) { b.error = 'None of the selected Pro Teams is legal, so there is nothing to play against.'; this.renderBatch(); return; }
            b.skipped = all.length - legal.length; const picked = this.sideAI.map((id) => this.choice(id)); b.label = this.teamLabel(0);
            b.matchup = picked[0].name + ' vs ' + picked[1].name; b.base = this.ai.stats ? Object.assign({}, this.ai.stats) : null;
            b.usesHybrid = picked.some((c) => c.id === 'hybrid' || c.id === 'fast');
            if (b.run) b.run.cancelled = true;
            try { b.run = new VM.BatchRun(this.env, this.data, { team: { name: b.label, slots: t.slots }, opponents: legal, n: b.n, seed: this.seed, randomSeeds: b.randomSeeds, rules: this.formatRules(), ai: this.ai, ais: picked.map((c) => c.ai) }); }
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
        viewer() { return this.session && this.session.viewerSide ? this.session.viewerSide() : 0; }
        /** Battle the playback is walking through: the open replay, or the live match. */
        actingBattle() {
            if (this.screen === 'replay' && this.replayer) return this.replayer.battle;
            return this.session ? this.session.battle : null;
        }
        /** Side drawn at the bottom of the field (your side in a match, side 0 in a replay). */
        actingSide() {
            if (this.screen === 'replay') return 0;
            const hum = this.session && this.session.humanSides ? this.session.humanSides() : [];
            return hum.length ? hum[0] : (this.session && this.session.localSide) || 0;
        }
        afterChange() {
            const s = this.session; const bt = s.battle;
            if (this.busy && this._playSession === s && this._playScene && this._playScene.isConnected) return; // picked up when the current playback ends
            const entries = bt.log.slice(this.lastLogLen).filter((e) => e.kind !== 'rng'); const fresh = entries.map((e) => e.text); this.lastLogLen = bt.log.length;
            if (fresh.length) this.say(fresh.slice(-6).join(' '));
            this.logTurn = null; this.playSfxForLog(fresh.join(' '));
            const scene = this.root && this.root.querySelector && this.root.querySelector('.bx-scene');
            const fx = this.win.MoveFX; const live = fx && !this.reduced && scene && scene.animate && this.screen === 'battle';
            if (live) { this.busy = true; this._playScene = scene; this._playSession = s; this._hidden = new Set(entries); this.playback(scene, bt, entries).catch(() => {}).then(() => { this.busy = false; this._hidden = null; if (this.session !== s || !scene.isConnected) return;
                    if (bt.log.length > this.lastLogLen) { this.afterChange(); return; } // more happened meanwhile: play it too
                    VM.battleView(bt, this.viewer()).sides.forEach((sd) => sd.active.forEach((m) => { if (m) this.prevHp[m.uid] = m.hpPct; }));
                    this.finishChange(); }); return; }
            this.finishChange();
            // no playback (e.g. the leads coming in): still show their ability banners
            const now = this.root && this.root.querySelector && this.root.querySelector('.bx-scene');
            if (now && this.screen === 'battle') entries.filter((e) => e.pop).reduce((p, e) => p.then(() => this.abilityPop(now, e.pop, 2 / this.speed)), Promise.resolve());
            const born = !this.reduced && fx && this.screen === 'battle' && this.root && this.root.querySelectorAll ? this.root.querySelectorAll('.bx-mon') : [];
            Array.from(born).forEach((el) => { if (el.animate) fx.swap({ k: () => 1 / this.speed, ball: (u) => this.ballOf(u) }, el, true); });
        }
        /** "Politoed's / Drizzle" banner on the owner's side of the field. Resolves once it has been readable; it fades out by itself. */
        abilityPop(scene, pop, k) {
            if (!scene.isConnected) return Promise.resolve();
            const own = pop.side === this.actingSide();
            const old = scene.querySelector('.bx-ability.' + (own ? 'own' : 'foe')); if (old) old.remove();
            const el = this.h('div', { class: 'bx-ability ' + (own ? 'own' : 'foe'), role: 'status' }, [this.h('span', { text: pop.name + '\u2019s' }), this.h('strong', { text: pop.ability })]);
            scene.appendChild(el);
            setTimeout(() => el.remove(), Math.max(1200, 2200 * k));
            return new Promise((r) => setTimeout(r, 750 * k));
        }
        finishChange() {
            const s = this.session; const bt = s.battle;
            // a turn is still playing (the online result can arrive mid-animation): the playback calls this again when it is done
            if (this.busy && this._playSession === s && this._playScene && this._playScene.isConnected) return;
            this._hidden = null; if (this.earlyEnd && this.earlyEnd(s)) return;
            if (s.ended) {
                if (this.onMatchEnd) this.onMatchEnd(s); this.screen = 'result';
                if (this.coach && this.coach.enabled) this.coach.finishAll(bt);
                this.render();
                return;
            }
            this.screen = bt.pending && bt.pending.type === 'preview' ? 'preview' : 'battle'; this.draft = null;
            if (this.coach && this.coach.enabled && bt.pending && bt.pending.sides.includes(this.coach.side) && bt.pending.got[this.coach.side] === undefined) {
                this.coach.prepareDecision(bt.choiceHistory);
                this.coach.stepShadow(2);
            }
            this.render();
        }
        /** Shows these log entries in the log panel right now (they were held back while the turn plays) without auto-scrolling. */
        revealLog(bt, list) {
            if (!this._hidden) return; let changed = false; list.forEach((e) => { if (this._hidden.delete(e)) changed = true; }); if (!changed) return;
            const old = this.root && this.root.querySelector ? this.root.querySelector('.bx-log') : null; if (!old || !old.replaceWith) return;
            const oldLg = old.querySelector ? old.querySelector('[data-log]') : null;
            const prevTop = oldLg ? oldLg.scrollTop : null;
            const next = this.viewLog(bt, this.actingSide());
            old.replaceWith(next);
            const newLg = next && next.querySelector ? next.querySelector('[data-log]') : null;
            if (newLg && prevTop != null) newLg.scrollTop = prevTop;
        }
        /** The pokeball a Pokemon uses in this battle: random, but the same every time for the same Pokemon and seed (so replays match). Art: assets/props/<ball>.png, see js/sim/props.js. */
        ballOf(uid) {
            const P = this.win && this.win.Sim && this.win.Sim.Props; if (!P || !P.ballName) return 'pokeball';
            const b = (this.session && this.session.battle) || (this.replayer && this.replayer.battle); return P.ballName(uid, b ? b.seed : '');
        }
        findBtMon(bt, uid) {
            if (!bt || !bt.sides) return null;
            for (let s = 0; s < bt.sides.length; s++) {
                const found = (bt.sides[s].team || []).find((m) => String(m.uid) === String(uid));
                if (found) return found;
            }
            return null;
        }
        /** Build an accurate mid-playback monView when a replacement Pokemon enters the field. */
        entryMonView(bt, entries, idx, e, viewer) {
            const btMon = this.findBtMon(bt, e.mon); if (!btMon) return null;
            const logPos = bt.log.indexOf(e);
            const logSlice = logPos >= 0 ? bt.log.slice(0, logPos + 1) : entries.slice(0, idx + 1);
            const mv = VM.monView(bt, btMon, viewer, logSlice);
            const hpM = /\((\d+)\/(\d+) HP\)/.exec(e.text || '');
            if (hpM) {
                const cur = Number(hpM[1]), mx = Number(hpM[2]);
                if (mv.own) { mv.hp = cur; mv.maxHp = mx; }
                mv.hpPct = mx ? Math.max(0, Math.round((cur / mx) * 1000) / 10) : 0;
            }
            mv.slot = e.slot != null ? e.slot : mv.slot;
            mv.fainted = false; mv.boosts = {}; mv.volatiles = []; mv.terastallized = false; mv.teraType = null;
            const alreadyMega = logSlice.some((x) => x.kind === 'mega' && String(x.mon) === String(e.mon) && /Mega Evolved/.test(x.text));
            const alreadyPrimal = logSlice.some((x) => x.kind === 'mega' && String(x.mon) === String(e.mon) && (x.primal || /Primal Reversion/.test(x.text)));
            const alreadyForm = alreadyMega || alreadyPrimal;
            const visName = (!mv.own && e.shown) || (alreadyForm ? btMon.speciesRec.Name : btMon.baseRec.Name);
            const visRec = (bt.data && bt.data.species && bt.data.species(visName)) || btMon.baseRec;
            mv.mega = alreadyMega;
            mv.primal = alreadyPrimal;
            mv.species = visName; mv.spriteName = visName;
            if (!alreadyForm && visRec) {
                mv.ability = mv.own ? btMon.baseAbility : (VM.revealed(bt, btMon, logSlice).ability ? btMon.baseAbility : null);
                mv.abilityDesc = (mv.ability && bt.data && bt.data.ability && bt.data.ability(mv.ability) && bt.data.ability(mv.ability).description) || '';
                mv.visTypes = [visRec.Type_1, visRec.Type_2].filter(Boolean);
                mv.types = (!mv.own && e.shown) ? [] : mv.visTypes.slice();
                mv.baseStats = { hp: visRec.HP, atk: visRec.Attack, def: visRec.Defense, spa: visRec['Sp.Atk'], spd: visRec['Sp.Def'], spe: visRec.Speed };
            }
            return mv;
        }
        upsertPlate(scene, mView, isOwn, slot, sideIdx) {
            if (!scene || !scene.querySelector || !mView) return null;
            const hud = scene.querySelector('.bx-hud.' + (isOwn ? 'own' : 'foe'));
            if (!hud) return null;
            const prev = this.prevHp[mView.uid];
            this.prevHp[mView.uid] = mView.hpPct;
            const nextEl = this.plate(mView, isOwn, slot, sideIdx, scene);
            if (!nextEl) return null;
            if (prev !== undefined) this.prevHp[mView.uid] = mView.hpPct;
            const plates = Array.from(hud.querySelectorAll ? hud.querySelectorAll('.bx-plate') : []);
            const existing = plates.find((p) => p.getAttribute('data-uid') === String(mView.uid) || (slot != null && p.getAttribute('data-slot') === String(slot)));
            if (existing && existing.replaceWith) { existing.replaceWith(nextEl); return nextEl; }
            const after = plates.find((p) => Number(p.getAttribute('data-slot')) > Number(slot)) || (!isOwn && hud.querySelector ? hud.querySelector('.bx-balls') : null);
            if (hud.insertBefore) hud.insertBefore(nextEl, after || null);
            else hud.appendChild(nextEl);
            return nextEl;
        }
        rmPlate(scene, uid, sideIdx, slot, liveMons) {
            if (liveMons && uid != null) liveMons.delete(String(uid));
            if (this._sceneMons && uid != null) this._sceneMons.delete(String(uid));
            if (!scene || !scene.querySelectorAll) return;
            const plates = Array.from(scene.querySelectorAll('.bx-plate'));
            plates.forEach((p) => {
                const matchUid = uid != null && p.getAttribute('data-uid') === String(uid);
                const matchSlot = sideIdx != null && slot != null && p.getAttribute('data-side') === String(sideIdx) && p.getAttribute('data-slot') === String(slot);
                if (matchUid || matchSlot) { if (p.remove) p.remove(); }
            });
            const tip = this._tipEl || scene.querySelector('[data-tooltip]');
            if (tip && uid != null && tip.getAttribute && tip.getAttribute('data-uid') === String(uid)) this.hideMonTooltip(scene);
        }
        /** Plays the turn's log one event at a time on the field as it was before the turn. Click the field to fast-forward. */
        async playback(scene, bt, entries) {
            const fx = this.win.MoveFX; let fast = false; const ctx = { scene, k: () => (fast ? .15 : 1) / this.speed, ball: (u) => this.ballOf(u) };
            scene.addEventListener('dblclick', () => { fast = true; });
            const panel = this.root.querySelector('.bx-choices'); if (panel) { panel.style.pointerEvents = 'none'; panel.style.opacity = '.4'; }
            const q = (cls, uid) => Array.from(scene.querySelectorAll(cls)).find((e) => e.getAttribute('data-uid') === String(uid));
            const el = (uid) => q('.bx-mon', uid); const viewer = this.screen === 'replay' ? null : this.viewer(); const v = VM.battleView(bt, viewer); const msg = this.root.querySelector('.bx-msg');
            const hum0 = this.actingSide();
            // Seed v.sides[i].conds from the pre-turn canvas so screens/tailwind cast mid-turn don't appear before their move runs.
            const prevAir = scene.querySelector && scene.querySelector('.bx-canvas.air');
            if (prevAir && prevAir.__fx && v && Array.isArray(v.sides)) {
                v.sides[hum0] = Object.assign({}, v.sides[hum0], { conds: Object.assign({}, prevAir.__fx.own || {}) });
                v.sides[1 - hum0] = Object.assign({}, v.sides[1 - hum0], { conds: Object.assign({}, prevAir.__fx.foe || {}) });
            }
            const liveMons = new Map(this._sceneMons || []);
            this._sceneMons = liveMons;
            const gone = {}; const shown = new Set(); const berryEffects = new Map();
            const refreshPlate = (uid) => {
                const mv = liveMons.get(String(uid)); if (!mv) return;
                const p = q('.bx-plate', uid);
                const slot = p ? Number(p.getAttribute('data-slot')) : mv.slot;
                const sideIdx = p ? Number(p.getAttribute('data-side')) : mv.side;
                const isOwn = sideIdx === hum0;
                this.upsertPlate(scene, mv, isOwn, slot, sideIdx);
                const tip = this._tipEl || (scene.querySelector ? scene.querySelector('[data-tooltip]') : null);
                if (tip && !tip.hidden && tip.getAttribute && tip.getAttribute('data-uid') === String(uid)) this.showMonTooltip(scene, mv);
            };
            const setHp = (x) => {
                const hp = /\((\d+)\/(\d+) HP\)/.exec(x.text); const p = hp && q('.bx-plate', x.mon);
                const mv = liveMons.get(String(x.mon));
                if (hp) {
                    const cur = Number(hp[1]), mx = Number(hp[2]);
                    const rawPct = mx ? Math.max(0, Math.round((cur / mx) * 1000) / 10) : 0;
                    const barPct = mx ? 100 * cur / mx : 0;
                    if (mv) { if (mv.own) { mv.hp = cur; mv.maxHp = mx; } mv.hpPct = rawPct; }
                    if (p) {
                        const hpCls = rawPct > 50 ? 'hp-ok' : rawPct > 20 ? 'hp-mid' : 'hp-low';
                        const bar = p.querySelector('.bx-hp > *'); const num = p.querySelector('.bx-hpnum');
                        const barWrap = p.querySelector('.bx-hp');
                        if (bar) {
                            bar.style.width = barPct + '%';
                            if (bar.classList) { bar.classList.remove('hp-ok', 'hp-mid', 'hp-low'); bar.classList.add(hpCls); }
                        }
                        if (barWrap && barWrap.setAttribute) { barWrap.setAttribute('aria-valuenow', Math.round(rawPct)); barWrap.setAttribute('title', Math.round(rawPct) + '%'); }
                        if (num) num.textContent = num.textContent.indexOf('/') >= 0 ? cur + '/' + mx + ' (' + Math.round(rawPct) + '%)' : Math.round(rawPct) + '%';
                        if (mv && p.setAttribute) p.setAttribute('aria-label', mv.name + ', ' + mv.hpPct + ' percent HP');
                    }
                    this.prevHp[x.mon] = rawPct; // so the end-of-turn redraw does not replay the drop
                    const tip = this._tipEl || (scene.querySelector ? scene.querySelector('[data-tooltip]') : null);
                    if (mv && tip && !tip.hidden && tip.getAttribute && tip.getAttribute('data-uid') === String(x.mon)) this.showMonTooltip(scene, mv);
                }
            };
            const revealAb = (monUid, abilityName) => {
                const mv = liveMons.get(String(monUid)); if (!mv) return;
                if (abilityName && mv.ability !== abilityName) {
                    mv.ability = abilityName;
                    const rec = bt.data && bt.data.ability ? bt.data.ability(abilityName) : null;
                    mv.abilityDesc = rec && rec.description ? rec.description : '';
                    refreshPlate(monUid);
                }
            };
            const revealIt = (monUid, consumed) => {
                const btMon = this.findBtMon(bt, monUid); const mv = liveMons.get(String(monUid));
                if (!btMon || !mv || !btMon.item) return;
                const label = consumed ? '(' + btMon.item + ' used)' : btMon.item;
                if (mv.item !== label) {
                    mv.item = label;
                    const rec = bt.data && bt.data.item ? bt.data.item(btMon.item) : null;
                    mv.itemDesc = rec && rec.description ? rec.description : '';
                    refreshPlate(monUid);
                }
            };
            for (let i = 0; i < entries.length; i++) {
                if (this.actingBattle() !== bt || !scene.isConnected) return;
                try {
                const e = entries[i]; let m = e.mon !== undefined ? el(e.mon) : null; if (msg) msg.textContent = e.text; this.revealLog(bt, [e]);
                if (e.pop) {
                    const popMv = Array.from(liveMons.values()).find((x) => x.side === e.pop.side && x.name === e.pop.name);
                    if (popMv && !popMv.own) revealAb(popMv.uid, e.pop.ability);
                    await this.abilityPop(scene, e.pop, ctx.k());
                } // the log line shows the moment the event starts, not after the animation
                if (!m) v.sides.forEach((sd) => sd.active.forEach((a) => { if (!m && a && e.text.indexOf(a.name + ' ') === 0) m = el(a.uid); }));
                if (!m && e.mon === undefined) {
                    liveMons.forEach((a) => { if (!m && a && e.text && (e.text.indexOf(a.name + ' ') === 0 || e.text.indexOf(a.name + "'s ") === 0)) m = el(a.uid); });
                }
                const targetUid = e.mon !== undefined ? e.mon : (m ? m.getAttribute('data-uid') : null);
                const ail = m && !e.moveType && !['switch', 'fail', 'ability', 'heal'].includes(e.kind) && !/cured|woke|thaw|snapped|defrost|no longer/i.test(e.text) ? (e.status || (/badly poison/i.test(e.text) ? 'tox' : /poison/i.test(e.text) ? 'psn' : /burn/i.test(e.text) ? 'brn' : /paraly/i.test(e.text) ? 'par' : /asleep|sleeping/i.test(e.text) ? 'slp' : /frozen|frostb/i.test(e.text) ? 'frz' : /confus/i.test(e.text) ? 'cnf' : null)) : null;
                if (e.kind === 'status' && targetUid && liveMons.has(String(targetUid))) {
                    const mv = liveMons.get(String(targetUid));
                    const nextSt = (e.cured || /cured|woke|thaw|snapped|defrost|no longer/i.test(e.text)) ? null : (e.status || (ail && ail !== 'cnf' ? ail : mv.status));
                    if (mv.status !== nextSt) { mv.status = nextSt; refreshPlate(targetUid); }
                } else if (ail && ail !== 'cnf' && targetUid && liveMons.has(String(targetUid))) {
                    const mv = liveMons.get(String(targetUid));
                    if (mv.status !== ail) { mv.status = ail; refreshPlate(targetUid); }
                }
                if (e.kind === 'item' && targetUid) {
                    // A stolen or flung Berry need not belong to the eater.
                    const holder = e.berry && this.findBtMon(bt, targetUid);
                    if (!e.berry || (holder && holder.itemConsumed && holder.item === e.berry)) {
                        revealIt(targetUid, !!e.berry || /used up|ate|consumed|hung on|restored|vanished/i.test(e.text));
                    }
                } else if (e.kind === 'ability' && targetUid && /Illusion wore off/i.test(e.text)) {
                    const mv = liveMons.get(String(targetUid)); const btMon = this.findBtMon(bt, targetUid);
                    if (mv && btMon) {
                        mv.name = e.name || btMon.name; mv.species = e.species || btMon.speciesRec.Name; mv.spriteName = mv.species;
                        mv.types = e.types || mv.types; mv.visTypes = mv.types.slice();
                        const spRec = bt.data && bt.data.species ? bt.data.species(mv.species) : btMon.speciesRec;
                        if (spRec) mv.baseStats = { hp: spRec.HP, atk: spRec.Attack, def: spRec.Defense, spa: spRec['Sp.Atk'], spd: spRec['Sp.Def'], spe: spRec.Speed };
                        if (m) {
                            const nextSp = this.spriteImg(mv.spriteName, { alt: mv.name, class: 'bx-sprite' }, null, m.classList.contains('own'), mv.shiny);
                            await this.ready(nextSp); const oldSp = m.querySelector('.bx-sprite'); if (oldSp) oldSp.replaceWith(nextSp);
                        }
                        if (e.ability) { mv.ability = e.ability; const rec = bt.data && bt.data.ability ? bt.data.ability(e.ability) : null; mv.abilityDesc = rec && rec.description ? rec.description : ''; }
                        refreshPlate(targetUid);
                    }
                } else if (e.kind === 'ability' && targetUid && e.forme) {
                    const mv = liveMons.get(String(targetUid)); const btMon = this.findBtMon(bt, targetUid);
                    if (mv) {
                        mv.species = e.forme; mv.spriteName = e.forme;
                        if (e.types) { mv.types = e.types.slice(); mv.visTypes = e.types.slice(); }
                        if (e.ability) { mv.ability = e.ability; const rec = bt.data && bt.data.ability ? bt.data.ability(e.ability) : null; mv.abilityDesc = rec && rec.description ? rec.description : ''; }
                        if (btMon && mv.own) mv.stats = Object.assign({ hp: btMon.maxHp }, btMon.stats);
                        const spRec = bt.data && bt.data.species ? bt.data.species(e.forme) : null;
                        if (spRec) mv.baseStats = { hp: spRec.HP, atk: spRec.Attack, def: spRec.Defense, spa: spRec['Sp.Atk'], spd: spRec['Sp.Def'], spe: spRec.Speed };
                        if (m) {
                            const nextSp = this.spriteImg(mv.spriteName, { alt: mv.name, class: 'bx-sprite' }, null, m.classList.contains('own'), mv.shiny);
                            await this.ready(nextSp); const oldSp = m.querySelector('.bx-sprite'); if (oldSp) oldSp.replaceWith(nextSp);
                        }
                        refreshPlate(targetUid);
                    }
                } else if (e.kind === 'ability' && targetUid) {
                    const btMon = this.findBtMon(bt, targetUid);
                    if (btMon && btMon.ability && e.text && e.text.includes(btMon.ability)) revealAb(targetUid, btMon.ability);
                }
                if (e.berry && m && fx.berry) {
                    await (berryEffects.get(e) || fx.berry(ctx, m, e.berry));
                    continue;
                }
                if (e.kind === 'damage' && !shown.has(e)) setHp(e);
                if (ail) await fx.ailment(ctx, m, ail === 'frb' ? 'frz' : ail);
                if (e.kind === 'miss' && m) { await fx.miss(ctx, m); continue; }
                if (e.crit && m) { await fx.crit(ctx, m); continue; }
                if (e.kind === 'move' && e.moveType && m) {
                    if (e.mon !== undefined && e.move && liveMons.has(String(e.mon))) {
                        const mv = liveMons.get(String(e.mon));
                        if (!mv.own) {
                            mv.revealedMoves = mv.revealedMoves || [];
                            const foundMv = mv.revealedMoves.find((x) => x.name === e.move);
                            if (foundMv) { foundMv.used = (foundMv.used || 0) + 1; if (foundMv.maxPp != null) foundMv.pp = Math.max(0, foundMv.maxPp - foundMv.used); }
                            else {
                                const rec = bt.data && bt.data.move ? bt.data.move(e.move) : null;
                                const btMon = this.findBtMon(bt, e.mon);
                                const slotMv = btMon && btMon.moves ? btMon.moves.find((x) => x.name === e.move) : null;
                                const maxPp = slotMv ? slotMv.maxPp : (rec && rec.pp != null ? rec.pp : null);
                                mv.revealedMoves.push({ name: e.move, type: rec ? rec.type : e.moveType, category: rec ? (rec.damage_class || rec.category) : e.category, power: rec ? rec.power : null, accuracy: rec ? rec.accuracy : null, priority: rec ? (rec.priority || 0) : 0, maxPp, pp: maxPp != null ? Math.max(0, maxPp - 1) : null, used: 1 });
                            }
                        } else if (mv.moves) {
                            const ownMv = mv.moves.find((x) => x.name === e.move);
                            if (ownMv && ownMv.pp > 0) ownMv.pp--;
                        }
                        const tip = this._tipEl || (scene.querySelector ? scene.querySelector('[data-tooltip]') : null);
                        if (tip && !tip.hidden && tip.getAttribute && tip.getAttribute('data-uid') === String(e.mon)) this.showMonTooltip(scene, mv);
                    }
                    if (/^(detect|spiky shield|king's shield|baneful bunker|silk trap|burning bulwark|wide guard|quick guard)$/i.test(e.move)) { ctx.name = e.move; try { await fx.protect(ctx, m); } finally { ctx.name = null; } continue; }
                    if (/^protect$/i.test(e.move)) { ctx.name = e.move; try { await fx.move(ctx, m, [m], e.moveType, e.category); } finally { ctx.name = null; } continue; }
                    // The engine records who each move was aimed at (after redirection). No targets means the move never got that far.
                    if (!e.targets) continue;
                    const hit = e.targets.map((uid) => el(uid)).filter(Boolean);
                    if (!hit.length) { const foe = /status/i.test(e.category) ? null : Array.from(scene.querySelectorAll('.bx-mon:not(.ko)')).find((x) => x.getAttribute('data-side') !== m.getAttribute('data-side')); hit.push(foe || m); }
                    // Collect damage entries per target so multi-hit moves animate every hit.
                    const first = new Map(); const extraHits = []; const firstLines = []; ctx.mult = 1;
                    for (let j = i + 1; j < entries.length && entries[j].kind !== 'move' && entries[j].kind !== 'turn'; j++) {
                        const x = entries[j];
                        if (x.kind === 'damage' && e.targets.includes(x.mon)) {
                            if (!first.has(x.mon)) { first.set(x.mon, x); firstLines.push(x); }
                            else extraHits.push(x);
                        } else if (x.kind === 'hit' && !extraHits.length) {
                            firstLines.push(x);
                        }
                        if (x.kind === 'hit' && x.mult && x.mult !== 1 && ctx.mult === 1) ctx.mult = x.mult;
                    }
                    const totalHits = 1 + extraHits.length;
                    ctx.hitTotal = totalHits;
                    ctx.onImpact = () => {
                        first.forEach((x, uid) => { setHp(x); shown.add(x); const t = el(uid); if (t) fx.hit(ctx, t); });
                        // Berries triggered by this hit start at impact, while
                        // the move's remaining effects are still playing.
                        if (fx.berry) for (let j = i + 1; j < entries.length && !['move', 'turn', 'switch'].includes(entries[j].kind); j++) {
                            const x = entries[j];
                            if (!x.berry || (!first.has(x.mon) && x.mon !== e.mon) || berryEffects.has(x)) continue;
                            const eater = el(x.mon);
                            if (eater) berryEffects.set(x, fx.berry(ctx, eater, x.berry).catch(() => {}));
                        }
                        this.revealLog(bt, firstLines);
                    }; // hit 1 damage lines appear with the first HP drop
                    ctx.knockedItem = null; ctx.knockedItemImg = null;
                    ctx.noItem = false; ctx.assuranceBoosted = false; ctx.avalancheBoosted = false; ctx.screensBroken = false;
                    ctx.isGhost = false; ctx.hpFrac = 1; ctx.targetHpFrac = 1;
                    const userBt = this.findBtMon(bt, e.mon);
                    if (userBt) {
                        ctx.isGhost = bt.typesOf ? bt.typesOf(userBt).includes('Ghost') : (userBt.types || []).includes('Ghost');
                        ctx.hpFrac = userBt.maxHp ? Math.max(0.15, userBt.hp / userBt.maxHp) : 1;
                    }
                    if (e.targets && e.targets.length) {
                        const tgtBt0 = this.findBtMon(bt, e.targets[0]);
                        if (tgtBt0 && tgtBt0.maxHp) ctx.targetHpFrac = Math.max(0.15, tgtBt0.hp / tgtBt0.maxHp);
                    }
                    if (/^acrobatics$/i.test(e.move) && userBt) ctx.noItem = !userBt.item || !!userBt.itemConsumed;
                    if (/^assurance$/i.test(e.move) && e.targets && e.targets.length) {
                        const tgtBt = this.findBtMon(bt, e.targets[0]);
                        if (tgtBt && tgtBt.damagedTurn === bt.turn) ctx.assuranceBoosted = true;
                        for (let j = i - 1; j >= 0 && entries[j].kind !== 'turn'; j--) {
                            if (entries[j].kind === 'damage' && entries[j].mon === e.targets[0]) { ctx.assuranceBoosted = true; break; }
                        }
                    }
                    if (/^avalanche$/i.test(e.move)) {
                        if (userBt && userBt.damagedTurn === bt.turn) ctx.avalancheBoosted = true;
                        for (let j = i - 1; j >= 0 && entries[j].kind !== 'turn'; j--) {
                            if (entries[j].kind === 'damage' && entries[j].mon === e.mon) { ctx.avalancheBoosted = true; break; }
                        }
                    }
                    if (/^brick break$/i.test(e.move)) {
                        for (let j = i + 1; j < entries.length && entries[j].kind !== 'move' && entries[j].kind !== 'turn'; j++) {
                            const x = entries[j];
                            if (x.kind === 'field' && (x.removed || /shattered/i.test(x.text || ''))) { ctx.screensBroken = true; break; }
                        }
                    }
                    if (/^knock off$/i.test(e.move)) {
                        for (let j = i + 1; j < entries.length && entries[j].kind !== 'move' && entries[j].kind !== 'turn'; j++) {
                            const x = entries[j];
                            if (x.kind === 'item' && /knocked off/i.test(x.text || '')) {
                                const mIt = x.item || (/knocked off .+?'s (.+?)!$/.exec(x.text || '') || [])[1];
                                if (mIt) {
                                    ctx.knockedItem = mIt;
                                    const raw = String(mIt).toLowerCase().trim();
                                    const slug = raw.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
                                    const clean = raw.replace(/[^a-z0-9]/g, '');
                                    if (typeof Image === 'function' && (slug || clean)) {
                                        const im = new Image();
                                        const srcs = [
                                            'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/' + slug + '.png',
                                            'https://www.serebii.net/itemdex/sprites/sv/' + clean + '.png',
                                            'https://www.serebii.net/itemdex/sprites/' + clean + '.png'
                                        ];
                                        let idx = 0;
                                        im.onerror = () => { idx++; if (idx < srcs.length) im.src = srcs[idx]; };
                                        im.src = srcs[0];
                                        ctx.knockedItemImg = im;
                                    }
                                }
                                break;
                            }
                        }
                    }
                    ctx.name = e.move; try { await fx.move(ctx, m, hit, e.moveType, e.category); } finally { ctx.name = null; ctx.onImpact = null; ctx.knockedItem = null; ctx.knockedItemImg = null; ctx.noItem = false; ctx.assuranceBoosted = false; ctx.avalancheBoosted = false; ctx.screensBroken = false; ctx.hitTotal = 1; }
                    if (extraHits.length) {
                        for (let hi = 0; hi < extraHits.length; hi++) {
                            if (!scene.isConnected) break;
                            const x = extraHits[hi];
                            shown.add(x);
                            const t = el(x.mon);
                            setHp(x);
                            this.revealLog(bt, [x]);
                            if (t && fx.multiHitStrike) {
                                await fx.multiHitStrike(ctx, m, t, e.moveType, e.category, hi + 2, totalHits);
                            } else {
                                if (t) fx.hit(ctx, t);
                                await new Promise((r) => setTimeout(r, Math.max(90, Math.round(175 * ctx.k()))));
                            }
                        }
                        const finalHitLines = [];
                        for (let j = i + 1; j < entries.length && entries[j].kind !== 'move' && entries[j].kind !== 'turn'; j++) {
                            if (entries[j].kind === 'hit' && !firstLines.includes(entries[j])) finalHitLines.push(entries[j]);
                        }
                        if (finalHitLines.length) this.revealLog(bt, finalHitLines);
                    }
                } else if (e.kind === 'dynamax' && targetUid && liveMons.has(String(targetUid))) {
                    const mv = liveMons.get(String(targetUid));
                    mv.dynamaxed = true;
                    mv.gigantamaxed = !!e.gigantamax;
                    mv.gmaxForme = e.forme || null;
                    const nextImg = (m && e.forme) ? this.spriteImg(e.forme, { alt: mv.name, class: 'bx-sprite' }, null, m.classList.contains('own'), mv.shiny) : null;
                    if (nextImg) await this.ready(nextImg);
                    const doSwap = nextImg ? () => {
                        const old = m.querySelector('.bx-sprite');
                        if (old) old.replaceWith(nextImg);
                        mv.species = e.forme; mv.spriteName = e.forme;
                        return nextImg;
                    } : null;
                    if (m && fx.dynamax) {
                        await fx.dynamax(ctx, m, doSwap, !!e.gigantamax);
                        m.classList.add('is-dynamax');
                        if (e.gigantamax) m.classList.add('is-gmax');
                    } else if (m) {
                        if (doSwap) doSwap();
                        m.classList.add('is-dynamax');
                        if (e.gigantamax) m.classList.add('is-gmax');
                        await new Promise((r) => setTimeout(r, 450 * ctx.k()));
                    }
                    refreshPlate(targetUid);
                } else if (e.kind === 'dynamaxEnd' && targetUid && liveMons.has(String(targetUid))) {
                    const mv = liveMons.get(String(targetUid));
                    const btMon = this.findBtMon(bt, targetUid);
                    const wasGmax = !!(e.gigantamax || mv.gigantamaxed || (mv.spriteName && /gmax$/i.test(mv.spriteName)));
                    const baseSp = e.baseSpecies || (btMon && btMon.baseRec && btMon.baseRec.Name) || mv.species;
                    mv.dynamaxed = false;
                    mv.gigantamaxed = false;
                    mv.gmaxForme = null;
                    if (wasGmax && baseSp) { mv.species = baseSp; mv.spriteName = baseSp; }
                    if (m) {
                        m.classList.remove('is-dynamax', 'is-gmax');
                        if (wasGmax && baseSp) {
                            const revertImg = this.spriteImg(baseSp, { alt: mv.name, class: 'bx-sprite' }, null, m.classList.contains('own'), mv.shiny);
                            await this.ready(revertImg);
                            const old = m.querySelector('.bx-sprite');
                            if (old) old.replaceWith(revertImg);
                        }
                    }
                    refreshPlate(targetUid);
                } else if (e.kind === 'tera' && targetUid && liveMons.has(String(targetUid))) {
                    const mv = liveMons.get(String(targetUid));
                    const btMon = this.findBtMon(bt, targetUid);
                    mv.terastallized = true; mv.teraType = e.teraType || mv.declaredTeraType || mv.teraType;
                    const tSlug = slug(mv.teraType || 'Normal');
                    // If Terapagos is transforming into Stellar Form on the next log entry, swap its sprite inside the Tera animation.
                    let formeEntry = null;
                    for (let j = i + 1; j < Math.min(entries.length, i + 4); j++) {
                        const nx = entries[j];
                        if (nx && nx.kind === 'ability' && String(nx.mon) === String(targetUid) && (nx.forme === 'Terapagos-Stellar' || (nx.forme && /^Ogerpon.*-Tera$/.test(nx.forme)))) { formeEntry = nx; break; }
                    }
                    const nextSpecies = formeEntry ? formeEntry.forme : null;
                    const nextImg = (m && nextSpecies) ? this.spriteImg(nextSpecies, { alt: mv.name, class: 'bx-sprite' }, null, m.classList.contains('own'), mv.shiny) : null;
                    if (nextImg) await this.ready(nextImg);
                    const doSwap = nextImg ? () => {
                        const old = m.querySelector('.bx-sprite');
                        if (old) old.replaceWith(nextImg);
                        mv.species = nextSpecies; mv.spriteName = nextSpecies;
                        if (formeEntry.ability) {
                            mv.ability = formeEntry.ability;
                            const rec = bt.data && bt.data.ability ? bt.data.ability(formeEntry.ability) : null;
                            mv.abilityDesc = rec && rec.description ? rec.description : '';
                        }
                        if (btMon && mv.own) mv.stats = Object.assign({ hp: btMon.maxHp }, btMon.stats);
                        const spRec = bt.data && bt.data.species ? bt.data.species(nextSpecies) : null;
                        if (spRec) mv.baseStats = { hp: spRec.HP, atk: spRec.Attack, def: spRec.Defense, spa: spRec['Sp.Atk'], spd: spRec['Sp.Def'], spe: spRec.Speed };
                        formeEntry._swappedInTera = true;
                        return nextImg;
                    } : null;
                    if (m && fx.tera) {
                        await fx.tera(ctx, m, mv.teraType || 'Normal', doSwap);
                        m.classList.add('is-tera', 'mvt-' + tSlug);
                    } else if (m) {
                        if (doSwap) doSwap();
                        m.className += ' tera-flash is-tera mvt-' + tSlug;
                        await new Promise((r) => setTimeout(r, 450 * ctx.k()));
                    }
                    refreshPlate(targetUid);
                } else if (e.kind === 'ability' && targetUid && e.forme && e._swappedInTera) {
                    refreshPlate(targetUid);
                } else if (e.kind === 'mega' && m && /Mega Evolved|Primal Reversion/.test(e.text)) {
                    if (e.species && msg) msg.textContent = e.text.replace(e.species, this.displaySpeciesName(e.species));
                    let form = null; v.sides.forEach((sd) => sd.active.forEach((x) => { if (x && x.uid === e.mon) form = x; }));
                    // A new image (not a new src on the old one): its load fallbacks use the Mega/Primal name and the right side. Built early so it preloads.
                    const into = /Mega Evolved into (.+)!$/.exec(e.text); const species = e.species || (form && form.spriteName) || (into && into[1]);
                    const next = species && this.spriteImg(species, { alt: species, class: 'bx-sprite' }, null, m.classList.contains('own'), form && form.shiny);
                    if (next) await this.ready(next);
                    await fx.mega(ctx, m, () => { const old = m.querySelector('.bx-sprite'); if (next && old) old.replaceWith(next); return next; });
                    const mv = liveMons.get(String(e.mon)); const btMon = this.findBtMon(bt, e.mon);
                    if (mv) {
                        if (e.primal) mv.primal = true; else mv.mega = true;
                        mv.species = species || mv.species; mv.spriteName = mv.species;
                        if (e.types) { mv.types = e.types.slice(); mv.visTypes = e.types.slice(); }
                        if (e.ability) { mv.ability = e.ability; const rec = bt.data && bt.data.ability ? bt.data.ability(e.ability) : null; mv.abilityDesc = rec && rec.description ? rec.description : ''; }
                        if (btMon) {
                            if (btMon.baseRec && mv.name === btMon.baseRec.Name) mv.name = mv.species;
                            if (btMon.item && !mv.item) { mv.item = btMon.item; const irec = bt.data && bt.data.item ? bt.data.item(btMon.item) : null; mv.itemDesc = irec && irec.description ? irec.description : ''; }
                            if (mv.own) mv.stats = Object.assign({ hp: btMon.maxHp }, btMon.stats);
                        }
                        const spRec = bt.data && bt.data.species ? bt.data.species(mv.species) : null;
                        if (spRec) mv.baseStats = { hp: spRec.HP, atk: spRec.Attack, def: spRec.Defense, spa: spRec['Sp.Atk'], spd: spRec['Sp.Def'], spe: spRec.Speed };
                        refreshPlate(e.mon);
                    }
                } else if (e.kind === 'field') {
                    let sideChanged = false;
                    const txt = String(e.text || '');
                    const HAZARD_KEYS = ['stealthRock', 'spikes', 'toxicSpikes', 'stickyWeb'];
                    if (e.clearAllHazards && v && Array.isArray(v.sides)) {
                        v.sides.forEach((sd) => {
                            const nc = Object.assign({}, sd.conds);
                            HAZARD_KEYS.forEach((hk) => { delete nc[hk]; });
                            sd.conds = nc;
                        });
                        sideChanged = true;
                    } else if (e.clearHazards && v && Array.isArray(v.sides) && (e.side === 0 || e.side === 1) && v.sides[e.side]) {
                        const nc = Object.assign({}, v.sides[e.side].conds);
                        HAZARD_KEYS.forEach((hk) => { delete nc[hk]; });
                        v.sides[e.side] = Object.assign({}, v.sides[e.side], { conds: nc });
                        sideChanged = true;
                    }
                    const sideKey = e.cond || (/Light Screen/i.test(txt) ? 'lightScreen' : /Aurora Veil/i.test(txt) ? 'auroraVeil' : /Reflect/i.test(txt) ? 'reflect' : /Tailwind/i.test(txt) ? 'tailwind' : /Safeguard/i.test(txt) ? 'safeguard' : /Stealth Rock|Pointed stones float/i.test(txt) ? 'stealthRock' : /Toxic Spikes|Poison spikes/i.test(txt) ? 'toxicSpikes' : /Spikes|Sharp steel spikes/i.test(txt) ? 'spikes' : /Sticky Web/i.test(txt) ? 'stickyWeb' : null);
                    const isHazard = sideKey && HAZARD_KEYS.includes(sideKey);
                    if (sideKey && v && Array.isArray(v.sides)) {
                        const isAdd = !e.removed && (isHazard ? (e.layers != null || /was set on|scattered|float in the air/i.test(txt)) : /took effect/i.test(txt));
                        const isRem = !!e.removed || /shattered|wore off|removed|petered out|blew away/i.test(txt);
                        if (isAdd || isRem) {
                            let targetSide = (e.side === 0 || e.side === 1) ? e.side : null;
                            if (/Screen Cleaner removed/i.test(txt)) {
                                v.sides.forEach((sd) => { sd.conds = Object.assign({}, sd.conds); delete sd.conds[sideKey]; });
                                sideChanged = true;
                            } else {
                                if (targetSide === null) {
                                    v.sides.forEach((sd, idx) => {
                                        if (sd.name && txt.indexOf(sd.name + "'s side") >= 0) targetSide = idx;
                                    });
                                }
                                if (targetSide === null && e.mon !== undefined) {
                                    const bm = this.findBtMon(bt, e.mon);
                                    if (bm) targetSide = isHazard ? (1 - bm.side) : bm.side;
                                }
                                if (targetSide !== null && v.sides[targetSide]) {
                                    const nc = Object.assign({}, v.sides[targetSide].conds);
                                    if (isAdd) {
                                        if (isHazard) nc[sideKey] = e.layers != null ? e.layers : ((sideKey === 'stealthRock' || sideKey === 'stickyWeb') ? true : ((nc[sideKey] || 0) + 1));
                                        else nc[sideKey] = 5;
                                    } else delete nc[sideKey];
                                    v.sides[targetSide] = Object.assign({}, v.sides[targetSide], { conds: nc });
                                    sideChanged = true;
                                }
                            }
                        }
                    }
                    const effWeather = (bt.field && bt.field.primal === 'desolateland' && e.weather === 'sun') ? 'harshsun'
                        : (bt.field && bt.field.primal === 'primordialsea' && e.weather === 'rain') ? 'heavyrain'
                        : e.weather;
                    const wtChanged = effWeather !== undefined && (effWeather !== scene.getAttribute('data-weather') || e.terrain !== scene.getAttribute('data-terrain'));
                    if (wtChanged || sideChanged) {
                        this.applyField(scene, v, { weather: effWeather !== undefined ? effWeather : scene.getAttribute('data-weather'), terrain: e.terrain !== undefined ? e.terrain : scene.getAttribute('data-terrain') });
                        if (wtChanged) await new Promise((r) => setTimeout(r, 650 * ctx.k()));
                    }
                } else if (e.kind === 'boost' && e.delta) {
                    const mv = targetUid != null ? liveMons.get(String(targetUid)) : null;
                    if (mv && e.stat) {
                        const nxt = Math.max(-6, Math.min(6, (mv.boosts[e.stat] || 0) + e.delta));
                        if (nxt === 0) delete mv.boosts[e.stat]; else mv.boosts[e.stat] = nxt;
                        refreshPlate(targetUid);
                    }
                    if (m) await fx.stat(ctx, m, e.stat, e.delta);
                } else if (e.kind === 'volatile' && m) {
                    const vt = String(e.text || '');
                    const mv = targetUid != null ? liveMons.get(String(targetUid)) : null;
                    const vTag = /flinch/i.test(vt) ? ['FLINCH!', '#facc15']
                        : /confus/i.test(vt) ? ['CONFUSED!', '#f59e0b']
                        : /leech seed|seeded/i.test(vt) ? ['SEEDED!', '#4ade80']
                        : /curse/i.test(vt) ? ['CURSED!', '#a855f7']
                        : /taunt/i.test(vt) ? ['TAUNTED!', '#ef4444']
                        : /encore/i.test(vt) ? ['ENCORED!', '#38bdf8']
                        : /disable/i.test(vt) ? ['DISABLED!', '#94a3b8']
                        : /drowsy|yawn/i.test(vt) ? ['DROWSY!', '#818cf8']
                        : /trapped|can no longer escape/i.test(vt) ? ['TRAPPED!', '#c084fc']
                        : /salt cure/i.test(vt) ? ['SALT CURE!', '#e2e8f0']
                        : /infatuat|in love/i.test(vt) ? ['INFATUATED!', '#f472b6']
                        : /substitute|decoy/i.test(vt) ? ['SUBSTITUTE!', '#5eead4']
                        : null;
                    const subFade = /substitute.*(faded|disappear|broke)/i.test(vt);
                    if (mv && subFade && Array.isArray(mv.volatiles)) {
                        mv.volatiles = mv.volatiles.filter((x) => x !== 'substitute');
                        m.classList.remove('has-sub');
                        const oldSub = m.querySelector('.bx-sub-doll'); if (oldSub) oldSub.remove();
                        refreshPlate(targetUid);
                    }
                    if (mv && vTag) {
                        const vk = vTag[0].toLowerCase().replace(/[^a-z]/g, '');
                        if (!Array.isArray(mv.volatiles)) mv.volatiles = [];
                        if (!mv.volatiles.includes(vk)) mv.volatiles.push(vk);
                        if (vk === 'substitute' && !subFade) {
                            m.classList.add('has-sub');
                            if (!m.querySelector('.bx-sub-doll')) {
                                const isOwnSub = m.classList.contains('own');
                                const doll = this.h('img', {
                                    src: 'https://play.pokemonshowdown.com/sprites/substitutes/gen5' + (isOwnSub ? '-back' : '') + '/substitute.png',
                                    alt: 'Substitute',
                                    class: 'bx-sub-doll'
                                });
                                m.appendChild(doll);
                            }
                        }
                        refreshPlate(targetUid);
                    }
                    if (vTag && fx.pop) fx.pop(fx.make ? fx.make(ctx) : null, m, vTag[0], vTag[1]);
                    if (/confus/i.test(vt) && fx.ailment) await fx.ailment(ctx, m, 'cnf');
                    else if (/flinch/i.test(vt) && fx.hit) await fx.hit(ctx, m);
                    else await new Promise((r) => setTimeout(r, 260 * ctx.k()));
                } else if (e.kind === 'protect' && e.blocked && m) { ctx.name = ''; await fx.protect(ctx, m); }
                else if (e.kind === 'damage' || e.kind === 'heal') {
                    if (shown.has(e)) continue;
                    setHp(e); if (m) await (e.kind === 'heal' ? fx.ailment(ctx, m, 'heal') : fx.hit(ctx, m));
                    await new Promise((r) => setTimeout(r, 200 * ctx.k()));
                } else if (e.kind === 'faint' && m) {
                    const mv = liveMons.get(String(e.mon));
                    if (mv) { mv.fainted = true; mv.hpPct = 0; if (mv.own) mv.hp = 0; refreshPlate(e.mon); }
                    await fx.faint(ctx, m); gone[e.mon] = 1;
                } else if (e.kind === 'switch' && (/withdrawn/.test(e.text) || /dragged out/.test(e.text))) {
                    const swM = m || (e.side != null && e.slot != null ? scene.querySelector('.bx-mon[data-side="' + e.side + '"][data-slot="' + e.slot + '"]') : null);
                    if (swM && /withdrawn/.test(e.text)) await fx.swap(ctx, swM, false);
                    this.rmPlate(scene, e.mon, e.side, e.slot, liveMons);
                    if (swM && swM.removeAttribute) swM.removeAttribute('data-uid');
                    if (e.mon !== undefined) gone[e.mon] = 1;
                } else if (e.kind === 'switch') {
                    let found = null; v.sides.forEach((sd, si) => sd.active.forEach((a, k) => { if (a && a.uid === e.mon) found = { a, si, k }; }));
                    if (e.slot !== undefined && e.slot !== null) { const own = e.side === hum0; found = { si: e.side, k: e.slot, a: { name: e.name, spriteName: (!own && e.shown) || e.species || (found && found.a.spriteName) } }; }
                    let box = found && scene.querySelector('.bx-mon[data-side="' + found.si + '"][data-slot="' + found.k + '"]');
                    if (found && !box) { // the fainted Pokemon left no element behind: make one for the replacement
                        const mine = found.si === hum0;
                        box = this.h('div', { class: 'bx-mon ' + (mine ? 'own' : 'foe') + ' s' + found.k, 'data-side': found.si, 'data-slot': found.k, tabindex: '0' }, [this.h('img', { class: 'bx-sprite' }), this.h('span', { class: 'bx-shadow' })]);
                        this.bindMonHover(box, scene);
                        scene.insertBefore(box, scene.querySelector('.bx-canvas.air'));
                    }
                    const mv = this.entryMonView(bt, entries, i, e, viewer);
                    if (mv && found) {
                        liveMons.set(String(mv.uid), mv);
                        this.upsertPlate(scene, mv, found.si === hum0, found.k, found.si);
                    }
                    if (box) { const next = this.spriteImg(found.a.spriteName, { alt: found.a.name, class: 'bx-sprite' }, null, box.classList.contains('own'), found.a.shiny);
                        await this.ready(next); // the ball is aimed using the sprite's size, so it has to be loaded
                        box.querySelector('.bx-sprite').replaceWith(next); box.style.transition = 'none';
                        box.querySelectorAll('.bx-shadow').forEach((x) => x.getAnimations().forEach((a) => a.cancel())); box.setAttribute('data-uid', e.mon); box.classList.remove('ko'); await fx.swap(ctx, box, true); }
                } else if (e.kind !== 'turn' && !ail) await new Promise((r) => setTimeout(r, 550 * ctx.k()));
                } catch (err) { if (this.win.console) this.win.console.error(err); await new Promise((r) => setTimeout(r, 600 * ctx.k())); }
            }
            await new Promise((r) => setTimeout(r, 500 * ctx.k()));
        }
        /** Resolves once a sprite has loaded (including its fallbacks), or after 2.5 seconds. */
        ready(img) {
            if (img.complete && img.naturalWidth) return Promise.resolve();
            return new Promise((r) => { img.addEventListener('load', r, { once: true }); setTimeout(r, 2500); });
        }
        /** Changes the sky, scene and field effects of the battlefield that is already on screen. */
        applyField(scene, v, e) {
            const field = Object.assign({}, v.field, { weather: e.weather || null, terrain: e.terrain || null });
            const next = Object.assign({}, v, { field }); const own = this.actingSide();
            const name = this.sceneName(next);
            Array.from(scene.classList).filter((c) => /^(sc|w|t)-/.test(c)).forEach((c) => scene.classList.remove(c));
            ['sc-' + name, e.weather && 'w-' + e.weather, e.terrain && 't-' + e.terrain].filter(Boolean).forEach((c) => scene.classList.add(c));
            scene.setAttribute('data-scene', name); scene.setAttribute('data-weather', e.weather); scene.setAttribute('data-terrain', e.terrain);
            ['ground', 'air'].forEach((layer) => { const old = scene.querySelector('.bx-canvas.' + layer); if (old) old.replaceWith(this.fxLayer(layer, next, own)); });
        }
        submit(side, choice) {
            if (this.busy) return { ok: false, error: 'Turn still playing.' };
            const historyBefore = this.session.battle.choiceHistory.slice();
            const r = this.session.submit(side, choice);
            if (!r.ok) { this.say(r.error); this.flash = r.error; this.render(); return r; }
            if (this.coach && this.coach.enabled && side === this.coach.side) {
                this.coach.recordPlayerChoice(historyBefore, choice);
                this.coachHintOpen = false;
            }
            this.flash = null; this.afterChange(); return r;
        }

        // -------------------------------------------------------------- team preview (team sheet)
        /** Picture from assets/ (type-icons/<type>_type.png, move-<category>.png); if the file is missing the plain element passed as `fallback` is shown instead. */
        assetIcon(file, cls, title, fallback) {
            const img = this.h('img', { src: '../assets/' + file, alt: title || '', title: title || '', class: cls, draggable: 'false' });
            if (img.addEventListener) img.addEventListener('error', () => { if (img.parentNode && fallback) img.parentNode.replaceChild(fallback, img); });
            return img;
        }
        typeImg(t, cls, fallback) { return this.assetIcon('type-icons/' + slug(t) + '_type.png', 'type-img ' + cls, String(t), fallback); }
        teraTypeImg(t, cls, fallback) { return this.assetIcon('type-icons/tera_type_' + slug(t) + '.png', 'tera-type-img ' + (cls || ''), 'Tera ' + String(t), fallback); }
        catImg(c, fallback) { return this.assetIcon('move-' + slug(c) + '.png', 'cat-img', String(c), fallback); }
        typeChip(t) { return this.typeImg(t, 'ty-img', this.h('span', { class: 'ty type-' + slug(t), title: t, text: String(t).slice(0, 3) })); }
        /** Item picture (same source and fallback as DexShared); removes itself if neither file loads. */
        itemIcon(item) {
            if (!item || /^none$/i.test(item)) return null;
            const used = /^\((.*) used\)$/.exec(item); const name = used ? used[1] : item; const clean = name.toLowerCase().replace(/[^a-z0-9]/g, '');
            const img = this.h('img', { class: 'item-img' + (used ? ' used' : ''), src: 'https://www.serebii.net/itemdex/sprites/sv/' + clean + '.png', alt: '', title: item, draggable: 'false' });
            let retried = false;
            if (img.addEventListener) img.addEventListener('error', () => { if (retried) { img.style.display = 'none'; return; } retried = true; img.src = 'https://www.serebii.net/itemdex/sprites/' + clean + '.png'; });
            return img;
        }
        sheetDetails(m) {
            const h = this.h.bind(this); const e = NATURE[String(m.nature || '').toLowerCase()];
            return h('div', { class: 'sd' }, [
                h('div', { class: 'sd-item' }, [this.itemIcon(m.item), h('span', { text: m.item || 'No item' })]),
                h('div', { class: 'sd-abil', text: m.ability || '' }),
                m.teraType ? h('div', { class: 'sd-tera', text: 'Tera: ' + m.teraType }) : null,
                h('div', { class: 'sd-nat' }, [h('span', { text: m.nature || 'Hardy' }), e ? h('b', { class: 'up', text: ' +' + STAT[e[0]] }) : null, e ? h('b', { class: 'down', text: ' \u2212' + STAT[e[1]] }) : null]),
                h('ul', { class: 'sd-moves' }, m.moves.map((mv) => h('li', { class: 'sd-move mvt-' + slug(mv.rec && mv.rec.type) }, [mv.rec && mv.rec.type ? this.typeImg(mv.rec.type, 'sd-ty-img', null) : null, h('span', { class: 'sd-mname', text: mv.name }), mv.rec && (mv.rec.damage_class || mv.rec.category) ? this.catImg(mv.rec.damage_class || mv.rec.category, null) : null])))]);
        }
        sheetMon(m, back, hidden) {
            const h = this.h.bind(this);
            return h('div', { class: 'sheet-mon' }, [hidden ? h('div', { class: 'sheet-q', text: '?' }) : this.spriteImg(m.baseRec.Name, { class: 'sheet-sprite', loading: 'lazy' }, null, back, m.shiny),
                h('div', { class: 'sheet-name' }, [h('strong', { text: hidden ? '???' : this.displaySpeciesName(m.species || m.name) }), hidden ? null : h('span', { class: 'ty-row' }, m.types.map((t) => this.typeChip(t)))])]);
        }
        viewPreview() {
            const h = this.h.bind(this); const s = this.session; if (!s.humanSides().length) return this.viewWaiting ? this.viewWaiting('preview') : h('p', { text: 'Waiting...' }); const side = s.humanSides()[0]; const bt = s.battle; const req = bt.getRequest(side); const foe = 1 - side;
            if (this.pass !== side && s.mode === 'hotseat' && side === 1 && !this.passed1) { return h('section', { class: 'sim-card' }, [h('h2', { text: 'Pass the device to ' + bt.sides[1].name }), this.btn('I am ' + bt.sides[1].name + ' - show my team', () => { this.passed1 = true; this.render(); }, { 'data-autofocus': '1' })]); }
            const pick = this.previewPick; const open = this.sheet === 'open';
            const tab = (label, val) => this.h('button', { type: 'button', class: 'sheet-tab' + (this.sheet === val ? ' on' : ''), 'aria-pressed': this.sheet === val ? 'true' : 'false', on: { click: () => { this.sheet = val; this.render(); } } }, label);
            // 6v6 brings everyone, so only the lead has to be picked; unpicked Pokemon follow in team order.
            const leadOnly = req.leads === 1 && req.bring === req.team.length && req.bring > 1;
            const must = req.must || [];
            const own = bt.sides[side].team.map((m) => {
                const k = pick.indexOf(m.teamIdx); const on = k >= 0; const required = must.includes(m.teamIdx);
                return h('button', { type: 'button', class: 'sim-pick sheet-cell own' + (on ? ' on' : '') + (required ? ' must' : ''), 'aria-pressed': on ? 'true' : 'false', 'aria-label': m.name + (required ? ', must bring' : '') + (on ? ', picked' : ''),
                    on: { click: () => {
                        const cur = this.previewPick;
                        if (cur.includes(m.teamIdx)) this.previewPick = cur.filter((x) => x !== m.teamIdx);
                        else if (cur.length < req.bring) {
                            // keep room for the Pokemon that must be brought
                            const waiting = must.filter((x) => x !== m.teamIdx && !cur.includes(x)).length;
                            if (!leadOnly && req.bring - cur.length - 1 < waiting) { this.say('Pick the must-bring Pokemon first.'); return; }
                            this.previewPick = cur.concat([m.teamIdx]);
                        }
                        this.render(); } } }, [
                    required ? h('span', { class: 'sim-must', text: 'Must bring' }) : null,
                    on ? h('span', { class: 'sim-order', text: k < req.leads ? (req.leads === 1 ? 'Lead' : 'Lead ' + (k + 1)) : 'Back ' + (k - req.leads + 1) }) : null, this.sheetDetails(m), this.sheetMon(m, false, false)]);
            });
            const foes = bt.sides[foe].team.map((m) => h('div', { class: 'sheet-cell foe' }, [this.sheetMon(m, false, this.hideFoe),
                open && !this.hideFoe ? this.sheetDetails(m) : h('div', { class: 'sheet-hidden', 'aria-label': 'Hidden until revealed', text: 'Hidden' })]));
            const ready = leadOnly ? pick.length >= 1 : pick.length === req.bring && must.every((i) => pick.includes(i));
            const fullOrder = () => this.previewPick.concat(leadOnly ? req.team.map((t) => t.teamIdx).filter((i) => !this.previewPick.includes(i)) : []);
            const hideBox = h('input', { type: 'checkbox', checked: this.hideFoe, 'aria-label': 'Hide opponent team' }); hideBox.addEventListener('change', () => { this.hideFoe = hideBox.checked; this.render(); });
            const canHint = this.coach && this.coach.mode === 'hint' && side === this.coach.side;
            return h('section', { class: 'sheet' }, [
                h('div', { class: 'sheet-tabs', role: 'group', 'aria-label': 'Team sheet mode' }, [tab('Open team sheet', 'open'), tab('Closed team sheet', 'closed'), this.onlineBar ? this.onlineBar() : null]),
                h('h2', { class: 'sr-only', text: 'Team preview: ' + bt.sides[side].name }),
                h('div', { class: 'sheet-cols' }, [
                    h('div', { class: 'sheet-side' }, [h('div', { class: 'sheet-head' }, [this.trainerImg(this.battleTrainer(side), side, 'sheet-trainer'), h('span', { class: 'sheet-tag you', text: bt.sides[side].name.toUpperCase() }), h('span', { class: 'sheet-team', text: this.teamNames[side] })]), h('div', { class: 'sheet-grid' }, own)]),
                    h('div', { class: 'sheet-vs', 'aria-hidden': 'true', text: 'VS' }),
                    h('div', { class: 'sheet-side' }, [h('div', { class: 'sheet-head' }, [this.trainerImg(this.battleTrainer(foe), foe, 'sheet-trainer'), h('span', { class: 'sheet-tag foe', text: bt.sides[foe].name.toUpperCase() }), h('span', { class: 'sheet-team', text: this.teamNames[foe] }), h('label', { class: 'sim-check sheet-hide' }, [hideBox, ' Hide'])]), h('div', { class: 'sheet-grid' }, foes)])]),
                h('p', { class: 'sheet-help', text: leadOnly ? 'Pick your lead. The rest of your team comes along; pick more to set their order.' : 'Choose ' + req.bring + ' Pokemon. ' + (req.leads === 1 ? 'The first one you pick is your lead.' : 'The first ' + req.leads + ' you pick are your leads.') }),
                must.length && !leadOnly ? h('p', { class: 'sheet-help sim-must-note', text: 'Must bring: ' + must.map((i) => bt.sides[side].team[i].name).join(', ') + '.' }) : null,
                canHint ? this.viewCoachHintWrap() : null,
                h('div', { class: 'sim-actions' }, [this.btn(leadOnly ? 'Confirm' : 'Confirm ' + pick.length + ' / ' + req.bring, () => { const order = fullOrder(); this.previewPick = []; this.submit(side, order); }, { class: 'sim-btn primary', disabled: !ready, 'data-autofocus': '1' }),
                    canHint ? this.btn(this.coachHintOpen ? 'Hide Coach Hint' : 'Coach Hint', () => { this.coachHintOpen = !this.coachHintOpen; this.refreshCoachViews(true); }, { class: 'sim-btn bx-coach-btn' + (this.coachHintOpen ? ' on' : '') }) : null,
                    this.btn('Back to setup', () => this.go('setup'))])]);
        }

        // -------------------------------------------------------------- battle
        monCard(m, own) {
            const h = this.h.bind(this); if (!m) return h('div', { class: 'sim-mon empty', text: 'empty' });
            const hpClass = m.hpPct > 50 ? 'hp-ok' : m.hpPct > 20 ? 'hp-mid' : 'hp-low';
            return h('div', { class: 'sim-mon' + (m.fainted ? ' fainted' : ''), 'data-uid': m.uid, role: 'group', 'aria-label': m.name + ', ' + m.hpPct + ' percent HP' }, [
                this.spriteImg(m.spriteName, { alt: m.name }, null, own, m.shiny),
                h('div', { class: 'sim-mon-info' }, [
                    h('div', {}, [h('strong', { text: m.name }), m.mega ? h('span', { class: 'sim-tag', text: 'Mega' }) : null, m.primal ? h('span', { class: 'sim-tag', text: 'Primal' }) : null, m.terastallized ? h('span', { class: 'sim-tag', text: 'Tera ' + m.teraType }) : null, m.status ? h('span', { class: 'sim-status s-' + m.status, text: STATUS[m.status] }) : null]),
                    h('div', {}, m.types.map((t) => h('span', { class: 'sim-type type-' + slug(t), text: t }))),
                    h('div', { class: 'sim-hp', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(m.hpPct) }, h('div', { class: 'sim-hp-fill ' + hpClass, style: 'width:' + m.hpPct + '%' })),
                    h('div', { class: 'sim-muted', text: m.hp !== undefined ? m.hp + ' / ' + m.maxHp + ' HP (' + m.hpPct + '%)' : m.hpPct + '% HP' }),
                    Object.keys(m.boosts).length ? h('div', {}, Object.keys(m.boosts).map((k) => h('span', { class: 'sim-chip ' + (m.boosts[k] > 0 ? 'up' : 'down'), text: STAT[k] + (m.boosts[k] > 0 ? '+' : '') + m.boosts[k] }))) : null,
                    h('div', { class: 'sim-muted', text: 'Ability: ' + (m.ability || '???') + '  Item: ' + (m.item || '???') }),
                    m.volatiles.length ? h('div', { class: 'sim-muted', text: m.volatiles.join(', ') }) : null])]);
        }

        // -------------------------------------------------------------- battle screen (scene + command panel + turn log)
        tyTag(t) { return this.typeImg(t, 'bx-ty-img', this.h('span', { class: 'bx-ty mvt-' + slug(t), title: t, text: String(t).slice(0, 3).toUpperCase() })); }
        typeIcon(t) { return this.typeImg(t, 'bx-ticon-img', this.h('span', { class: 'bx-ticon mvt-' + slug(t), title: t, 'aria-hidden': 'true' })); }
        /** Backdrop for AUTO: follows the weather (terrain and rooms are drawn as separate layers on top, so everything can overlap). */
        sceneName(v) {
            if (this.scene && this.scene !== 'auto') return this.scene;
            const w = v && v.field && v.field.weather;
            return w === 'rain' ? 'storm' : w === 'sand' ? 'desert' : (w === 'snow' || w === 'hail') ? 'snow' : w === 'sun' ? 'day' : w === 'strongwinds' ? 'dusk' : 'meadow';
        }
        /** Little pokeball row: one ball per Pokemon brought, dimmed when fainted. */
        balls(sd) {
            const h = this.h.bind(this); const all = sd.active.concat(sd.bench).filter(Boolean);
            return h('div', { class: 'bx-balls', 'aria-label': all.filter((m) => !m.fainted).length + ' of ' + all.length + ' Pokemon left' }, all.map((m, i) => this.ballDot(m, i)));
        }
        /** One little ball of the row: the Pokemon's own ball (same one its send-out uses). Art from assets/props/<ball>.png when it exists, else drawn in that ball's colours. */
        ballDot(m, i) {
            const P = this.win && this.win.Sim && this.win.Sim.Props; const name = this.ballOf(m.uid != null ? m.uid : 'x' + i);
            const art = (url) => 'background:url("' + String(url).replace(/"/g, '%22') + '") center/contain no-repeat;border:0;border-radius:0';
            const known = P && P.ballLoaded ? P.ballLoaded(name) : undefined;
            const span = this.h('span', { class: 'bx-ball' + (m.fainted ? ' ko' : ''), title: m.fainted ? m.name + ' (fainted)' : (m.hp !== undefined ? m.name : 'Pokemon'), 'aria-hidden': 'true', style: P && P.ballCss ? (known ? art(known) : 'background:' + P.ballCss(name)) : null });
            if (P && P.loadBall && known === undefined) P.loadBall(name).then((url) => { if (url && span.style) span.style.cssText = art(url); });
            return span;
        }
        /** Hover / focus detail tooltip showing full info for own mons and revealed info for foes. */
        renderMonTooltip(m) {
            const h = this.h.bind(this);
            const types = (m.visTypes && m.visTypes.length ? m.visTypes : m.types) || [];
            const hpStr = m.hp !== undefined ? `${m.hp} / ${m.maxHp} HP (${m.hpPct}%)` : `${m.hpPct}% HP`;
            const nat = m.nature ? NATURE[String(m.nature).toLowerCase()] : null;
            const boosts = Object.keys(m.boosts || {});
            const statRow = (obj, label) => obj ? h('div', { class: 'bx-tt-row' }, [
                h('span', { class: 'bx-tt-lbl', text: label }),
                h('div', { class: 'bx-tt-val bx-tt-stats' }, [
                    ['HP', 'hp', obj.hp], ['Atk', 'atk', obj.atk], ['Def', 'def', obj.def],
                    ['SpA', 'spa', obj.spa], ['SpD', 'spd', obj.spd], ['Spe', 'spe', obj.spe]
                ].map(([lbl, k, val]) => {
                    const stCls = nat ? (STAT[nat[0]] === lbl ? ' up' : STAT[nat[1]] === lbl ? ' down' : '') : '';
                    return h('div', { class: 'bx-tt-stat' + stCls }, [h('small', { text: lbl }), String(val != null ? val : '?')]);
                }))
            ]) : null;
            const mvRow = (mv) => h('li', { class: 'bx-tt-mv mvt-' + slug(mv.type || 'Normal') }, [
                mv.type ? this.typeImg(mv.type, 'sd-ty-img', null) : null,
                h('span', { class: 'bx-tt-mv-n', title: mv.name, text: mv.name }),
                h('span', { class: 'bx-tt-mv-m', text: [mv.power ? mv.power : null, mv.maxPp != null ? ((mv.pp != null ? mv.pp : mv.maxPp) + '/' + mv.maxPp) : (mv.used ? mv.used + 'x' : null)].filter(Boolean).join(' \u00b7 ') })
            ]);
            let moveEls = [];
            if (m.own && m.moves) {
                moveEls = m.moves.map(mvRow);
            } else {
                const rev = m.revealedMoves || [];
                moveEls = rev.map(mvRow);
                const rem = Math.max(0, (m.moveCount || 4) - rev.length);
                for (let u = 0; u < rem; u++) moveEls.push(h('li', { class: 'bx-tt-mv unknown' }, h('span', { class: 'bx-tt-mv-n', text: '? Unrevealed' })));
            }
            const abText = m.own ? (m.ability || 'None') : (m.ability || 'Unrevealed');
            const itText = m.own ? (m.item || 'None') : (m.item || (m.itemRemoved ? 'None (removed)' : 'Unrevealed'));
            return [
                h('div', { class: 'bx-tt-head' }, [
                    this.spriteImg(m.spriteName, { class: 'bx-tt-sprite', alt: m.name }, null, false, m.shiny),
                    h('div', { class: 'bx-tt-title' }, [
                        h('div', { class: 'bx-tt-name-row' }, [
                            h('strong', { text: this.displaySpeciesName((m.mega || m.primal) && m.species ? m.species : m.name) }),
                            m.species && m.species !== m.name ? h('span', { class: 'sim-muted', text: '(' + m.species + ')' }) : null,
                            m.mega ? h('span', { class: 'bx-flag', text: 'MEGA' }) : null,
                m.primal ? h('span', { class: 'bx-flag', text: 'PRIMAL' }) : null,
                            m.terastallized && m.teraType ? this.teraTypeImg(m.teraType, 'bx-tera-hud', h('span', { class: 'bx-flag', text: 'TERA ' + String(m.teraType).toUpperCase() })) : null,
                            m.status ? h('span', { class: 'bx-flag st-' + m.status, text: STATUS[m.status] }) : null,
                            m.fainted ? h('span', { class: 'bx-flag', text: 'KO' }) : null
                        ]),
                        h('div', { class: 'bx-tt-sub' }, [
                            h('span', { text: 'Lv.' + (m.level || 50) + (m.gender ? ' ' + m.gender : '') }),
                            h('span', { text: hpStr }),
                            h('span', { class: 'bx-types' }, types.map((t) => this.tyTag(t)))
                        ])
                    ])
                ]),
                h('div', { class: 'bx-tt-sec' }, [
                    boosts.length || (m.volatiles && m.volatiles.length) ? h('div', { class: 'bx-tt-row' }, [
                        h('span', { class: 'bx-tt-lbl', text: 'Status' }),
                        h('div', { class: 'bx-tt-val bx-tags' }, boosts.map((k) => h('span', { class: 'bx-tag ' + (m.boosts[k] > 0 ? 'up' : 'down'), text: STAT[k] + ' ' + (m.boosts[k] > 0 ? '+' : '\u2212') + Math.abs(m.boosts[k]) }))
                            .concat((m.volatiles || []).map((x) => h('span', { class: 'bx-tag', text: x }))))
                    ]) : null,
                    h('div', { class: 'bx-tt-row' }, [
                        h('span', { class: 'bx-tt-lbl', text: 'Ability' }),
                        h('div', { class: 'bx-tt-val' }, [
                            h('strong', { class: m.ability ? '' : 'bx-tt-unk', text: abText }),
                            m.abilityDesc ? h('div', { class: 'bx-tt-desc', text: m.abilityDesc }) : null
                        ])
                    ]),
                    h('div', { class: 'bx-tt-row' }, [
                        h('span', { class: 'bx-tt-lbl', text: 'Item' }),
                        h('div', { class: 'bx-tt-val' }, [
                            m.item ? this.itemIcon(m.item) : null,
                            h('strong', { class: m.item ? '' : 'bx-tt-unk', text: itText }),
                            m.itemDesc ? h('div', { class: 'bx-tt-desc', text: m.itemDesc }) : null
                        ])
                    ]),
                    m.own ? h('div', { class: 'bx-tt-row' }, [
                        h('span', { class: 'bx-tt-lbl', text: 'Nature' }),
                        h('div', { class: 'bx-tt-val' }, [
                            h('span', { text: m.nature || 'Hardy' }),
                            nat ? h('span', { class: 'sim-muted', text: ` (+${STAT[nat[0]]}, -${STAT[nat[1]]})` }) : null,
                            m.declaredTeraType ? h('span', { class: 'sim-muted', text: ' \u00b7 Tera: ' + m.declaredTeraType }) : null
                        ])
                    ]) : (m.terastallized ? h('div', { class: 'bx-tt-row' }, [
                        h('span', { class: 'bx-tt-lbl', text: 'Tera' }),
                        h('div', { class: 'bx-tt-val', text: m.teraType })
                    ]) : null),
                    m.own ? statRow(m.stats, 'Stats') : statRow(m.baseStats, 'Base'),
                    h('div', { class: 'bx-tt-row' }, [
                        h('span', { class: 'bx-tt-lbl', text: 'Moves' }),
                        h('ul', { class: 'bx-tt-val bx-tt-moves' }, moveEls)
                    ])
                ])
            ];
        }
        showMonTooltip(scene, mView) {
            if (!mView) return;
            const tip = this._tipEl || (scene && scene.querySelector ? scene.querySelector('[data-tooltip]') : null);
            if (!tip) return;
            tip.hidden = false;
            if (tip.removeAttribute) tip.removeAttribute('hidden');
            tip.className = 'bx-tooltip ' + (mView.own ? 'own' : 'foe');
            if (tip.setAttribute) tip.setAttribute('data-uid', String(mView.uid));
            tip.textContent = '';
            this.renderMonTooltip(mView).forEach((ch) => { if (ch) tip.appendChild(ch); });
        }
        hideMonTooltip(scene) {
            const tip = this._tipEl || (scene && scene.querySelector ? scene.querySelector('[data-tooltip]') : null);
            if (!tip) return;
            tip.hidden = true;
            if (tip.setAttribute) tip.setAttribute('hidden', '');
            if (tip.removeAttribute) tip.removeAttribute('data-uid');
            tip.textContent = '';
        }
        bindMonHover(el, scene) {
            if (!el || !el.addEventListener) return;
            const show = () => {
                if (this.draft && this.draft.pendingTarget) return;
                const uid = el.getAttribute('data-uid');
                const mv = uid != null && this._sceneMons ? this._sceneMons.get(String(uid)) : null;
                if (mv) this.showMonTooltip(scene, mv);
            };
            const hide = () => this.hideMonTooltip(scene);
            el.addEventListener('mouseenter', show);
            el.addEventListener('focus', (ev) => { if (ev && ev.target && ev.target.matches && !ev.target.matches(':focus-visible')) return; show(); });
            el.addEventListener('mouseleave', hide);
            el.addEventListener('blur', hide);
            el.addEventListener('click', (ev) => {
                const uid = el.getAttribute('data-uid');
                const tip = this._tipEl || (scene && scene.querySelector ? scene.querySelector('[data-tooltip]') : null);
                const same = tip && !tip.hidden && tip.getAttribute && tip.getAttribute('data-uid') === String(uid);
                if (ev && ev.stopPropagation) ev.stopPropagation();
                if (same) hide(); else show();
            });
        }
        /** Name plate: name, type tags, status, HP bar (exact HP on your side, percent on the foe's) and stat/volatile tags. */
        plate(m, isOwn, slot, sideIdx, sceneRef) {
            const h = this.h.bind(this); if (!m) return null;
            if (this._sceneMons) this._sceneMons.set(String(m.uid), m);
            const cls = m.hpPct > 50 ? 'hp-ok' : m.hpPct > 20 ? 'hp-mid' : 'hp-low';
            const prev = this.prevHp[m.uid]; this._nextHp[m.uid] = m.hpPct;
            const raf = this.win && this.win.requestAnimationFrame; const animate = !!raf && !this.reduced && prev !== undefined && prev !== m.hpPct;
            const fill = h('div', { class: 'bx-hp-fill ' + cls, style: 'width:' + (animate ? prev : m.hpPct) + '%' });
            if (animate) raf.call(this.win, () => raf.call(this.win, () => { if (fill.style) fill.style.width = m.hpPct + '%'; }));
            const hpText = m.hp !== undefined ? m.hp + '/' + m.maxHp + ' (' + Math.round(m.hpPct) + '%)' : Math.round(m.hpPct) + '%';
            const tags = Object.keys(m.boosts).map((k) => h('span', { class: 'bx-tag ' + (m.boosts[k] > 0 ? 'up' : 'down'), text: STAT[k] + ' ' + (m.boosts[k] > 0 ? '+' : '\u2212') + Math.abs(m.boosts[k]) }))
                .concat(m.volatiles.map((x) => h('span', { class: 'bx-tag', text: x })));
            const sub = [m.item, m.ability].filter(Boolean).join(' \u00b7 ');
            const attrs = { class: 'bx-plate ' + (isOwn ? 'own' : 'foe') + (m.fainted ? ' ko' : ''), 'data-uid': m.uid, role: 'group', 'aria-label': m.name + ', ' + m.hpPct + ' percent HP', tabindex: '0' };
            if (sideIdx !== undefined && sideIdx !== null) attrs['data-side'] = sideIdx;
            if (slot !== undefined && slot !== null) attrs['data-slot'] = slot;
            const el = h('div', attrs, [
                h('div', { class: 'bx-plate-top' }, [h('strong', { class: 'bx-name', text: this.displaySpeciesName((m.mega || m.primal) && m.species ? m.species : m.name) }), m.mega ? h('span', { class: 'bx-flag', text: 'MEGA' }) : null, m.primal ? h('span', { class: 'bx-flag', text: 'PRIMAL' }) : null, m.terastallized && m.teraType ? this.teraTypeImg(m.teraType, 'bx-tera-hud', h('span', { class: 'bx-flag', text: 'TERA ' + String(m.teraType).slice(0, 3).toUpperCase() })) : null,
                    m.status ? h('span', { class: 'bx-flag st-' + m.status, text: STATUS[m.status] }) : null, h('span', { class: 'bx-types' }, m.types.map((t) => this.tyTag(t)))]),
                h('div', { class: 'bx-hprow' }, [h('span', { class: 'bx-hplbl', text: 'HP' }), h('div', { class: 'bx-hp', role: 'progressbar', title: Math.round(m.hpPct) + '%', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(m.hpPct) }, fill)]),
                h('div', { class: 'bx-hpnum', text: hpText }),
                tags.length ? h('div', { class: 'bx-tags' }, tags) : null,
                sub && (isOwn || m.item || m.ability) ? h('div', { class: 'bx-sub' }, [this.itemIcon(m.item), h('span', { class: 'bx-sub-txt', text: sub })]) : null]);
            // Cross-highlight matching battle log lines on hover/focus/click
            if (el && el.addEventListener) {
                const nmLow = String(m.name || '').toLowerCase();
                const toggleLink = (on) => {
                    if (!this.root || !this.root.querySelectorAll) return;
                    const rows = this.root.querySelectorAll('.bx-ev');
                    rows.forEach((r) => {
                        const hit = on && nmLow && String(r.textContent || '').toLowerCase().includes(nmLow);
                        if (r.classList) r.classList[hit ? 'add' : 'remove']('is-linked');
                    });
                };
                el.addEventListener('mouseenter', () => toggleLink(true));
                el.addEventListener('mouseleave', () => toggleLink(false));
                el.addEventListener('focus', () => toggleLink(true));
                el.addEventListener('blur', () => toggleLink(false));
                el.addEventListener('click', () => toggleLink(true));
            }
            this.bindMonHover(el, sceneRef);
            return el;
        }
        /** One Pokemon standing on its platform (back sprite for your side, front sprite for the foe). */
        fieldMon(m, isOwn, k, sideIdx, sceneRef) {
            const h = this.h.bind(this); if (!m) return null;
            if (this._sceneMons) this._sceneMons.set(String(m.uid), m);
            const pt = this.draft && this.draft.pendingTarget;
            const isTarget = !!(pt && pt.move && pt.move.targets && pt.move.targets.some((t) => t.side === sideIdx && t.slot === k));
            const tg = isTarget ? (isOwn ? ' tgt-ally tgt-pick' : ' tgt-foe tgt-pick') : '';
            const prev = this.prevHp[m.uid]; const hit = prev !== undefined && m.hpPct < prev && !this.reduced;
            const picked = '';
            const teraCls = m.terastallized && m.teraType ? ' is-tera mvt-' + slug(m.teraType) : '';
            const dmaxCls = m.dynamaxed ? (' is-dynamax' + (m.gigantamaxed ? ' is-gmax' : '')) : '';
            const hasSub = Array.isArray(m.volatiles) && m.volatiles.includes('substitute');
            const subDoll = hasSub ? h('img', {
                src: 'https://play.pokemonshowdown.com/sprites/substitutes/gen5' + (isOwn ? '-back' : '') + '/substitute.png',
                alt: 'Substitute',
                class: 'bx-sub-doll'
            }) : null;
            const onPick = isTarget ? (ev) => {
                if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
                if (ev.preventDefault) ev.preventDefault();
                if (ev.stopPropagation) ev.stopPropagation();
                this.flashTargets([]);
                const d = this.draft;
                if (!d || !d.pendingTarget) return;
                const p = d.pendingTarget;
                d.slots[p.slot] = { kind: 'move', moveIndex: p.move.index, target: { side: sideIdx, slot: k }, mega: !!(d.mega === p.slot), tera: !!(d.tera === p.slot), dynamax: !!(d.dynamax === p.slot) };
                d.pendingTarget = null;
                const btNow = this.session && this.session.battle;
                const reqNow = btNow && btNow.getRequest ? btNow.getRequest(d.side) : null;
                if (reqNow && reqNow.active) { const j = reqNow.active.findIndex((a, idx) => a && !d.slots[idx]); if (j >= 0) d.tab = j; }
                this.render();
            } : null;
            const el = h('div', {
                class: 'bx-mon ' + (isOwn ? 'own' : 'foe') + ' s' + k + tg + picked + teraCls + dmaxCls + (hasSub ? ' has-sub' : '') + (m.fainted ? ' ko' : '') + (hit ? ' hit' : ''),
                'data-uid': m.uid, 'data-side': sideIdx, 'data-slot': k,
                role: isTarget ? 'button' : null,
                'aria-label': isTarget ? ('Target ' + (isOwn ? 'ally ' : 'foe ') + m.name) : null,
                tabindex: '0',
                on: onPick ? { click: onPick, keydown: onPick } : null
            },
                [this.spriteImg(m.spriteName, { alt: m.name, class: 'bx-sprite' }, null, isOwn, m.shiny), subDoll, h('span', { class: 'bx-shadow' })]);
            this.bindMonHover(el, sceneRef);
            return el;
        }
        /** Flash the given {side, slot} Pokemon on the battlefield (hover preview of who a move will hit). No re-render, so the hover is not lost. */
        flashTargets(list) {
            const els = this.root && this.root.querySelectorAll ? this.root.querySelectorAll('.bx-mon') : [];
            for (let i = 0; i < els.length; i++) {
                const e = els[i]; const on = (list || []).some((t) => String(t.side) === e.getAttribute('data-side') && String(t.slot) === e.getAttribute('data-slot'));
                if (on) e.classList.add('flash-tgt'); else e.classList.remove('flash-tgt');
            }
        }
        /** Who a move will hit, for the hover flash: every foe for spread moves, foes + ally for hit-everything moves, the only choice if there is just one. */
        moveHits(bt, side, slot, m) {
            const live = (sd) => bt.sides[sd].active.map((x, i) => (x && !x.fainted ? { side: sd, slot: i } : null)).filter(Boolean);
            if (m.targetType === 'allAdjacentFoes') return live(1 - side);
            if (m.targetType === 'allAdjacent') return live(1 - side).concat(live(side).filter((t) => t.slot !== slot));
            if (m.targetType === 'self' || m.targetType === 'allySide' || m.targetType === 'allyTeam') return m.targetType === 'self' ? [{ side, slot }] : live(side);
            if (m.targetType === 'foeSide' || m.targetType === 'randomNormal') return live(1 - side);
            if (m.targetType === 'all') return live(side).concat(live(1 - side));
            return m.targets && m.targets.length === 1 ? m.targets : [];
        }
        notes(v) {
            const h = this.h.bind(this); const items = v.badges.field.map((b) => ({ side: '', text: b.text, kind: b.kind }));
            v.sides.forEach((sd, i) => v.badges.sides[i].forEach((b) => items.push({ side: sd.name + ': ', text: b, kind: 'side' })));
            return items.length ? h('div', { class: 'bx-field-strip', 'aria-label': 'Field conditions' }, items.map((x) => h('span', { class: 'bx-chip field-' + x.kind, text: x.side + x.text }))) : null;
        }
        fxLayer(layer, v, own) {
            const cv = this.h('canvas', { class: 'bx-canvas ' + layer, 'aria-hidden': 'true' });
            FieldFX.mount(cv, { layer: layer, weather: v.field.weather, terrain: v.field.terrain, rooms: v.field.rooms || [], own: v.sides[own].conds, foe: v.sides[1 - own].conds }, this.reduced);
            return cv;
        }
        /** Trainer sprite id of one side of the battle on screen (replays and old saves without one get the default). */
        battleTrainer(side) {
            const teams = this.screen === 'replay' && this.replayer ? this.replayer.replay.teams : this.session && this.session.setup.teams;
            const t = teams && teams[side];
            return (t && Data.trainerSlug(t.trainer)) || DEFAULT_TRAINERS[side];
        }
        /**
         * The pixel-style battlefield. Layers, back to front: sky, props(sky), hills, ground, props(back), platforms, props(floor), terrain effect,
         * Pokemon, weather effect, props(front), room effects, HUD. Weather, terrain and rooms are independent layers, so any mix can be on at once.
         */
        arena(v, own) {
            const h = this.h.bind(this); const foe = 1 - own; const sc = this.sceneName(v); const f = v.field || { rooms: [] };
            this._sceneMons = new Map();
            const cls = 'bx-scene bx-fxed sc-' + sc + (v.singles ? ' singles' : '') + (f.weather ? ' w-' + f.weather : '') + (f.terrain ? ' t-' + f.terrain : '') + (f.rooms || []).map((r) => ' r-' + r).join('') + (this.reduced ? ' still' : '');
            const tip = h('div', { class: 'bx-tooltip', role: 'tooltip', 'data-tooltip': '1', hidden: true });
            this._tipEl = tip;
            const scene = h('div', { class: cls, 'data-scene': sc, 'data-weather': f.weather || '', 'data-terrain': f.terrain || '', 'data-rooms': (f.rooms || []).join(','), on: { click: () => this.hideMonTooltip(scene) } }, [
                h('span', { class: 'bx-sky', 'aria-hidden': 'true' }),
                h('span', { class: 'bx-moon', 'aria-hidden': 'true' }),
                h('span', { class: 'bx-lights', 'aria-hidden': 'true' }),
                h('span', { class: 'bx-stands', 'aria-hidden': 'true' }),
                h('span', { class: 'bx-crowd', 'aria-hidden': 'true' }),
                h('span', { class: 'bx-led', 'aria-hidden': 'true' }),
                h('span', { class: 'bx-ground', 'aria-hidden': 'true' }),
                h('span', { class: 'bx-court', 'aria-hidden': 'true' }),
                this.fxLayer('ground', v, own),
                this.trainerImg(this.battleTrainer(foe), foe, 'bx-trainer foe'), this.trainerImg(this.battleTrainer(own), own, 'bx-trainer own'),
                v.sides[foe].active.map((m, k) => this.fieldMon(m, false, k, foe)), v.sides[own].active.map((m, k) => this.fieldMon(m, true, k, own)),
                this.fxLayer('air', v, own),
                h('div', { class: 'bx-hud foe', 'aria-label': 'Opponent' }, [v.sides[foe].active.map((m, k) => this.plate(m, false, k, foe)), this.balls(v.sides[foe])]),
                h('div', { class: 'bx-hud own', 'aria-label': 'Your side' }, [this.balls(v.sides[own]), v.sides[own].active.map((m, k) => this.plate(m, true, k, own))]),
                this.notes(v),
                h('div', { class: 'bx-corner' }, [h('span', { class: 'bx-turn' }, [h('span', { class: 'bx-live-dot', 'aria-hidden': 'true' }), 'Turn ' + v.turn])]),
                tip]);
            const Props = (this.win && this.win.Sim && this.win.Sim.Props) || globalThis.Sim && globalThis.Sim.Props;
            if (Props && Props.loadStadium) {
                const applyBg = (url) => {
                    if (!url || !scene || !scene.querySelector) return;
                    let bg = scene.querySelector('.bx-bg-img');
                    if (!bg) {
                        bg = h('img', { class: 'bx-bg-img', alt: '', 'aria-hidden': 'true', decoding: 'sync', fetchpriority: 'high' });
                        scene.insertBefore(bg, scene.firstChild);
                    }
                    bg.src = url;
                    if (scene.classList) scene.classList.add('has-custom-bg');
                };
                const cached = Props.stadiumLoaded ? Props.stadiumLoaded(sc) : undefined;
                if (cached) applyBg(cached);
                else if (cached === undefined) Props.loadStadium(sc).then(applyBg);
            }
            return scene;
        }
        lastLine(bt) { for (let i = bt.log.length - 1; i >= 0; i--) { const e = bt.log[i]; if (e.kind !== 'rng' && e.kind !== 'turn' && e.kind !== 'start') return e.text; } return ''; }
        /** Message box + sound / scene / speed controls under the field. */
        dock(text, eff) {
            const h = this.h.bind(this); const names = { auto: 'AUTO', day: 'DAY', meadow: 'ARENA', dusk: 'DUSK', cave: 'CAVE', desert: 'DESERT', snow: 'SNOW', storm: 'STORM' };
            const cyc = ['auto', 'day', 'meadow', 'dusk', 'cave', 'desert', 'snow', 'storm']; const cur = this.scene || 'auto';
            return [h('div', { class: 'bx-msg', role: 'status', text: text || '\u00a0' }), h('div', { class: 'bx-ctrl bx-transport', role: 'toolbar', 'aria-label': 'Battle controls' }, [
                this.btn(this.sound ? '\u266a' : '\u266b', () => { this.sound = !this.sound; try { this.win.localStorage.setItem('sim_sound', this.sound ? '1' : '0'); } catch (e) { /* ignore */ } if (this.sound) this.blip('hit'); this.render(); }, { class: 'sim-btn bx-cbtn bx-icon-btn' + (this.sound ? ' is-on' : ''), title: this.sound ? 'SFX On (click to mute)' : 'SFX Off (click to enable)', 'aria-label': this.sound ? 'SFX on' : 'SFX off', 'aria-pressed': this.sound ? 'true' : 'false' }),
                this.btn(this.musicMuted ? '\ud83d\udd07' : '\ud83d\udd0a', () => { this.toggleMusicMute(); this.render(); }, { class: 'sim-btn bx-cbtn bx-icon-btn' + (!this.musicMuted ? ' is-on' : ''), title: this.musicMuted ? 'BGM Muted' : 'BGM On', 'aria-label': this.musicMuted ? 'Unmute music' : 'Mute music', 'aria-pressed': this.musicMuted ? 'true' : 'false' }),
                (() => {
                    const rng = h('input', { type: 'range', class: 'bx-vol-slider', min: '0', max: '1', step: '0.05', value: String(this.musicMuted ? 0 : this.musicVol), title: 'Music volume', 'aria-label': 'Music volume' });
                    rng.addEventListener('input', () => this.setMusicVol(rng.value));
                    return rng;
                })(),
                this.btn('\u25a4', () => { this.scene = cyc[(cyc.indexOf(cur) + 1) % cyc.length]; try { this.win.localStorage.setItem('sim_scene', this.scene); } catch (e) { /* ignore */ } this.render(); }, { class: 'sim-btn bx-cbtn bx-icon-btn', title: 'Backdrop: ' + (cur === 'auto' ? ((eff && names[eff]) || 'ARENA') + ' (Auto)' : names[cur]), 'aria-label': 'Backdrop: ' + (cur === 'auto' ? 'automatic' : names[cur].toLowerCase()) }),
                (() => {
                    const steps = [0.75, 1, 1.5, 2, 4];
                    const sel = h('select', { class: 'sim-btn bx-cbtn bx-speed-sel', title: 'Animation speed', 'aria-label': 'Animation speed' },
                        steps.map((v) => h('option', { value: String(v), text: v + '\u00d7', selected: Number(this.speed) === v }))
                    );
                    sel.addEventListener('change', () => {
                        this.speed = Number(sel.value) || 1;
                        const screen = this.root && this.root.querySelector && this.root.querySelector('.sim-screen.sim-bt');
                        if (screen && screen.style && screen.style.setProperty) screen.style.setProperty('--bx-spd', String(1 / this.speed));
                        try { this.win.localStorage.setItem('sim_speed', String(this.speed)); } catch (e) { /* storage is optional */ }
                    });
                    return sel;
                })()])];
        }
        playSfx(name, fallbackKind) {
            if (!this.sound || !name) return;
            if (typeof Audio !== 'function') { if (fallbackKind) this.blip(fallbackKind, true); return; }
            const cache = this._sfxCache || (this._sfxCache = {});
            const exts = this._sfxExts || ['wav', 'mp3', 'ogg', 'm4a', 'aac', 'flac', 'webm', 'opus'];
            const playUrl = (url) => {
                try {
                    const a = new Audio(url);
                    a.volume = 0.6;
                    const pr = a.play();
                    if (pr && typeof pr.catch === 'function') pr.catch(() => {});
                } catch (e) { /* audio is optional */ }
            };
            if (Object.prototype.hasOwnProperty.call(cache, name)) {
                if (cache[name]) playUrl(cache[name]);
                else if (fallbackKind) this.blip(fallbackKind, true);
                return;
            }
            const tryExt = (idx) => {
                if (idx >= exts.length) {
                    cache[name] = false;
                    if (fallbackKind) this.blip(fallbackKind, true);
                    return;
                }
                const url = '../assets/music/effects/' + name + '.' + exts[idx];
                try {
                    const probe = new Audio(url);
                    probe.volume = 0.6;
                    let settled = false;
                    const fail = () => {
                        if (settled) return;
                        settled = true;
                        tryExt(idx + 1);
                    };
                    const ok = () => {
                        if (settled) return;
                        settled = true;
                        cache[name] = url;
                    };
                    probe.addEventListener('error', fail, { once: true });
                    probe.addEventListener('canplay', ok, { once: true });
                    const pr = probe.play();
                    if (pr && typeof pr.then === 'function') {
                        pr.then(ok, (err) => {
                            // If autoplay policy blocked rather than bad source, keep URL cached
                            if (err && err.name === 'NotAllowedError') { settled = true; cache[name] = url; }
                            else fail();
                        });
                    }
                } catch (e) {
                    tryExt(idx + 1);
                }
            };
            tryExt(0);
        }
        playSfxForLog(text) {
            if (!this.sound || !text) return;
            const s = String(text);
            const match = (re, name, fb) => { if (re.test(s)) { this.playSfx(name, fb); return true; } return false; };
            if (match(/fainted/i, 'faint', 'faint')) return;
            if (match(/Focus Sash/i, 'focus-sash')) return;
            if (match(/Sturdy/i, 'sturdy')) return;
            if (match(/disguise was busted|Disguise/i, 'disguise-break')) return;
            if (match(/balloon popped|Air Balloon/i, 'air-balloon-pop')) return;
            if (match(/Weakness Policy/i, 'weakness-policy')) return;
            if (match(/Psychic Terrain/i, 'psychic-terrain-block')) return;
            if (match(/critical hit/i, 'critical-hit', 'super')) return;
            if (match(/super effective/i, 'super-effective', 'super')) return;
            if (match(/not very effective/i, 'not-very-effective', 'hit')) return;
            if (match(/doesn't affect|had no effect|is immune/i, 'no-effect')) return;
            if (match(/missed|avoided the attack/i, 'missed-attack')) return;
            if (match(/protected itself/i, 'protected-attack')) return;
            if (match(/But it failed!.*(Protect|Detect|Spiky Shield|King's Shield|Baneful Bunker|Silk Trap|Burning Bulwark|Obstruct|Max Guard)/i, 'protect-fail')) return;
            if (match(/put in a substitute/i, 'substitute-create')) return;
            if (match(/substitute faded/i, 'substitute-destroy')) return;
            if (match(/flinched/i, 'flinch')) return;
            if (match(/Rapid Spin/i, 'rapid-spin-clear')) return;
            if (match(/Defog/i, 'defog-clear')) return;
            if (match(/Stealth Rock|pointed stones dug/i, 'stealth-rock')) return;
            if (match(/hurt by the spikes|Spikes/i, 'spikes-damage')) return;
            if (match(/Toxic Spikes/i, 'toxic-spikes')) return;
            if (match(/Sticky Web/i, 'sticky-web')) return;
            if (match(/Rocky Helmet/i, 'rocky-helmet')) return;
            if (match(/Rough Skin|Iron Barbs/i, 'rough-skin-iron-barbs')) return;
            if (match(/Life Orb/i, 'life-orb-recoil')) return;
            if (match(/Leftovers/i, 'leftovers-recovery')) return;
            if (match(/Black Sludge/i, 'black-sludge')) return;
            if (match(/Trick|Switcheroo/i, 'item-exchange')) return;
            if (match(/Encore/i, 'encore-activate')) return;
            if (match(/Taunt/i, 'taunt-activate')) return;
            if (match(/disabled/i, 'move-disabled')) return;
            if (match(/must recharge/i, 'recharge-required')) return;
            if (match(/no PP left/i, 'pp-depleted')) return;
            if (match(/Berry/i, 'berry-consume')) return;
            if (match(/ate its|consumed its|used its/i, 'item-consume')) return;
            if (match(/Trick Room|Wonder Room|Magic Room/i, 'room-change')) return;
            if (match(/Light Screen|Reflect|Aurora Veil/i, 'screen-change')) return;
            if (match(/Sunlight|Rain|Sandstorm|Snow|Hail|Desolate Land|Primordial Sea|Delta Stream/i, 'weather-change')) return;
            if (match(/Grassy Terrain|Electric Terrain|Misty Terrain|Psychic Terrain/i, 'terrain-change')) return;
            if (match(/was cured|cured its/i, 'status-cure')) return;
            if (match(/was burned|was poisoned|badly poisoned|was paralyzed|fell asleep|was frozen/i, 'status-inflict')) return;
            if (match(/rose|sharply rose|drastically rose/i, 'stat-increase')) return;
            if (match(/fell|harshly fell|severely fell/i, 'stat-decrease')) return;
            if (match(/sent out|switched in/i, 'switch-pokemon')) return;
            if (match(/withdrew|returned/i, 'pokemon-recall')) return;
            if (match(/lost \d+ HP/i, 'hp-decrease', 'hit')) return;
        }
        blip(kind, _rawOnly) {
            if (!this.sound) return;
            if (!_rawOnly) {
                const map = { faint: 'faint', super: 'super-effective', hit: 'hp-decrease', crit: 'critical-hit' };
                if (map[kind]) { this.playSfx(map[kind], kind); return; }
            }
            const AC = this.win && (this.win.AudioContext || this.win.webkitAudioContext); if (!AC) return;
            try {
                this.audio = this.audio || new AC(); const a = this.audio;
                const tone = (f, t, dur, vol) => { const o = a.createOscillator(); const g = a.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.value = vol; g.gain.exponentialRampToValueAtTime(.0001, t + dur); o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur); };
                if (kind === 'win') { tone(523, a.currentTime, .16, .05); tone(659, a.currentTime + .12, .16, .05); tone(784, a.currentTime + .24, .28, .05); return; }
                if (kind === 'loss') { tone(392, a.currentTime, .2, .05); tone(311, a.currentTime + .16, .22, .045); tone(196, a.currentTime + .34, .4, .04); return; }
                if (kind === 'tie') { tone(440, a.currentTime, .18, .04); tone(440, a.currentTime + .2, .22, .03); return; }
                const o = a.createOscillator(); const g = a.createGain(); const f = kind === 'faint' ? 150 : kind === 'super' ? 720 : kind === 'hit' ? 330 : 440;
                o.type = 'square'; o.frequency.value = f; if (kind === 'faint') o.frequency.linearRampToValueAtTime(70, a.currentTime + .25); g.gain.value = .04; g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + .18 + (kind === 'faint' ? .12 : 0));
                o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + .32);
            } catch (e) { /* audio is optional */ }
        }
        viewBattle() {
            const h = this.h.bind(this); const s = this.session; const bt = s.battle; const viewer = this.viewer(); const v = VM.battleView(bt, viewer);
            const hum = s.humanSides(); const own = hum.length ? hum[0] : this.actingSide();
            this._nextHp = {}; this._prompt = null; this._kb = null; this._selHits = [];
            const canHint = this.coach && this.coach.mode === 'hint' && hum.includes(this.coach.side);
            const top = h('div', { class: 'bt-bar' }, [this.btn('\u2039 Forfeit', () => this.go('setup'), { class: 'sim-btn bt-forfeit' }), h('span', { class: 'sim-muted', text: 'Seed ' + v.seed }), this.onlineBar ? this.onlineBar() : null,
                h('span', { class: 'sim-spacer' }),
                canHint ? this.btn(this.coachHintOpen ? 'Hide Hint' : 'Coach Hint', () => { this.coachHintOpen = !this.coachHintOpen; this.refreshCoachViews(true); }, { class: 'sim-btn bx-coach-btn' + (this.coachHintOpen ? ' on' : ''), 'aria-expanded': this.coachHintOpen ? 'true' : 'false' }) : null,
                this.btn('Export log', () => this.download('battle-log.txt', s.exportLog(true))), this.btn('Export replay', () => this.download('battle-replay.json', JSON.stringify(s.exportReplay()), 'application/json'))]);
            let panel;
            if (!hum.length) { panel = this.waitingPanel ? this.waitingPanel() : h('p', { text: 'Waiting\u2026' }); this._prompt = this.lastLine(bt); }
            else if (s.mode === 'hotseat' && this.pass !== hum[0] && hum[0] === 1 && bt.pending.type !== 'preview') { panel = h('div', { class: 'bx-pass' }, [h('h3', { text: 'Pass the device to ' + bt.sides[1].name }), this.btn('I am ' + bt.sides[1].name, () => { this.pass = 1; this.render(); }, { 'data-autofocus': '1', class: 'sim-btn primary' })]); this._prompt = 'Pass the device to ' + bt.sides[1].name + '.'; }
            else panel = this.viewChoice(hum[0]);
            if (this.pass !== null && hum[0] === 0) this.pass = null;
            const scene = this.arena(v, own); this.prevHp = this._nextHp;
            return h('div', { class: 'sim-screen sim-bt bx', style: '--bx-spd:' + (1 / this.speed) }, [top, h('div', { class: 'bx-app' }, [
                h('div', { class: 'bx-left' }, [scene, this.dock(this._prompt, scene.getAttribute('data-scene'))]),
                h('aside', { class: 'bx-cmd', 'aria-label': 'Choices and battle log' }, [h('section', { class: 'bx-choices', 'aria-label': 'Your choices' }, [canHint ? this.viewCoachHintWrap() : null, panel]), this.viewLog(bt, own)])])]);
        }

        viewChoice(side) {
            const h = this.h.bind(this); const bt = this.session.battle; const req = bt.getRequest(side);
            if (!req) { this._prompt = this.lastLine(bt); return h('p', { text: 'Waiting\u2026' }); }
            const d = this.draft && this.draft.side === side ? this.draft : (this.draft = { side, slots: [null, null], pendingTarget: null, mega: null, tera: null, dynamax: null, tab: null, sw: false, expert: false });
            const flash = this.flash ? h('p', { class: 'sim-error', role: 'alert', text: this.flash }) : null;
            const benchSprite = (b) => { const t = bt.sides[side].team[b.teamIdx]; return t ? this.spriteImg(t.baseRec.Name, { class: 'bt-bench-img', alt: '' }, null, false, t.shiny) : null; };
            if (req.type === 'switch') {
                this._prompt = 'Choose a Pokemon to send in.';
                const rows = req.slots.map((slot, k) => h('fieldset', { class: 'sim-slot' }, [h('legend', { text: bt.activeSlots === 1 ? 'Send in a Pokemon' : 'Send in a Pokemon for slot ' + (slot + 1) }), h('div', { class: 'bx-bench' }, req.bench.map((b) => {
                    const short = req.count < req.slots.length; // fewer Pokemon left than empty slots: picking one moves it, nothing is locked
                    const used = !short && d.slots.some((x, j) => j !== k && x && x.teamIdx === b.teamIdx);
                    return this.h('button', { type: 'button', class: 'sim-btn bench-btn' + (d.slots[k] && d.slots[k].teamIdx === b.teamIdx ? ' sel' : ''), disabled: used, 'aria-pressed': d.slots[k] && d.slots[k].teamIdx === b.teamIdx ? 'true' : 'false', on: { click: () => { if (short) d.slots = [null, null]; d.slots[k] = { teamIdx: b.teamIdx }; this.render(); } } }, [benchSprite(b), h('span', { class: 'bench-txt' }, [h('strong', { text: b.name }), h('small', { text: b.hp + '/' + b.maxHp + ' HP' })])]);
                }))]));
                const ready = req.slots.filter((_, k) => d.slots[k]).length === req.count;
                return h('div', { class: 'bx-switchreq' }, [h('h3', { text: bt.sides[side].name + ': choose replacements' }), flash, req.count < req.slots.length ? h('p', { class: 'sim-muted', text: 'Only one Pokemon left: choose which slot it goes into.' }) : null, rows, this.btn('Confirm', () => this.submit(side, req.slots.map((_, k) => (d.slots[k] ? d.slots[k].teamIdx : null))), { class: 'sim-btn primary confirm-btn bx-go', disabled: !ready, 'data-autofocus': '1' })]);
            }
            const previews = this.showPreview ? req.active.map((a, slot) => (a ? VM.movePreviews(bt, bt.sides[side].active[slot]) : null)) : [];
            const first = req.active.findIndex(Boolean); if (d.tab == null || !req.active[d.tab]) d.tab = first;
            const advance = () => { const j = req.active.findIndex((a, k) => a && !d.slots[k]); if (j >= 0) d.tab = j; };
            const kb = this._kb = { moves: [], sw: null, go: null, clear: null };
            const mkBig = (kind, iconFile, label, sub, on, set, extraIcon) => {
                const icon = this.assetIcon('type-icons/' + iconFile, 'bt-gimmick-icon', label, h('span', { class: 'bt-gimmick-fb', text: label.slice(0, 1) }));
                return this.h('button', {
                    type: 'button',
                    class: 'sim-btn big-toggle is-' + kind + (on ? ' on' : ''),
                    'aria-pressed': on ? 'true' : 'false',
                    'aria-label': label + (sub ? ' - ' + sub : ''),
                    on: { click: () => set(!on) }
                }, [
                    icon,
                    h('span', { class: 'bt-gimmick-txt' }, [
                        h('b', { text: label }),
                        sub ? h('span', { text: sub }) : null
                    ]),
                    extraIcon || null
                ]);
            };
            const slotsUi = req.active.map((a, slot) => {
                if (!a) return null; const dec = d.slots[slot]; const act = slot === d.tab;
                const head = h('legend', { class: 'ch-q sr-only' }, [h('span', { text: 'What does ' }), h('strong', { text: a.name }), h('span', { text: ' do?' }), a.trapped ? h('span', { class: 'sim-tag', text: 'trapped' }) : null]);
                if (a.forced) {
                    const card = this.btn('Continue with ' + (a.forced.move || 'locked move'), () => { d.slots[slot] = { kind: 'forced' }; advance(); this.render(); }, { class: 'sim-btn move-btn bx-move' + (dec ? ' sel' : '') });
                    if (act) kb.moves.push(card); return h('fieldset', { class: 'sim-slot', hidden: !act }, [head, h('div', { class: 'bx-moves' }, card)]);
                }
                const btMon = bt.sides[side].active[slot];
                const dmaxPreview = d.dynamax === slot && !a.dynamaxed && btMon && bt._maxMoveRec;
                const dmaxMon = dmaxPreview ? Object.assign({}, btMon, { dynamaxed: true, gigantamaxed: !!(bt._gmaxSpec && bt._gmaxSpec(btMon)) }) : null;
                const effMoves = (dmaxPreview ? a.moves.map((orig) => {
                    const rm = btMon.moves && btMon.moves[orig.index];
                    if (!rm || !rm.rec) return orig;
                    const mr = bt._maxMoveRec(dmaxMon, rm.rec);
                    const info = bt.moveInfo(mr);
                    const tt = bt.targetTypeFor(dmaxMon, info);
                    const to = bt._targetOptions(dmaxMon, tt);
                    return Object.assign({}, orig, {
                        name: mr.name, type: mr.type, category: mr.damage_class, power: mr.power, accuracy: mr.accuracy,
                        targetType: tt, needsTarget: to.needs, targets: to.targets
                    });
                }) : a.moves).map((orig) => {
                    if (!btMon || !bt.moveTypeOf) return orig;
                    const rm = btMon.moves && btMon.moves[orig.index];
                    const rec = dmaxPreview && rm && rm.rec ? bt._maxMoveRec(dmaxMon, rm.rec) : (rm && rm.rec ? (bt._signatureMoveRec ? bt._signatureMoveRec(btMon, rm.rec) : rm.rec) : null);
                    if (!rec || rec.damage_class === 'Status') return orig;
                    const liveType = bt.moveTypeOf(dmaxPreview ? dmaxMon : btMon, rec);
                    return liveType && liveType !== orig.type ? Object.assign({}, orig, { type: liveType }) : orig;
                });
                const moves = effMoves.map((m) => {
                    const sel = dec && dec.kind === 'move' && dec.moveIndex === m.index;
                    const pv = previews[slot] ? previews[slot][m.index] : null;
                    const lines = pv ? pv.targets.map((t) => {
                        const p = t.preview; if (!p) return null; const tm = bt.sides[t.side].active[t.slot];
                        const txt = p.immune ? 'no effect' : p.fixed ? 'fixed damage' : (Math.min(100, p.minPct) === Math.min(100, p.maxPct) ? Math.min(100, p.maxPct) : Math.round(Math.min(100, p.minPct)) + '\u2013' + Math.round(Math.min(100, p.maxPct))) + '%';
                        const ko = !p.immune && !p.fixed && p.koChance > 0 ? h('span', { class: 'bx-ko' + (p.ohko ? ' sure' : ''), text: p.ohko ? 'KO' : Math.round(p.koChance * 100) + '% KO' }) : null;
                        return h('span', { class: 'bx-pv' }, [tm ? this.spriteImg(tm.displaySpecies || tm.speciesRec.Name, { class: 'bx-pv-img', alt: tm.name, title: tm.name }, null, false, tm.shiny) : null, h('span', { class: 'sim-pv', text: txt }), ko]);
                    }).filter(Boolean) : [];
                    const card = this.h('button', { type: 'button', class: 'sim-btn move-btn bx-move mvt-' + slug(m.type) + (sel ? ' sel' : ''), disabled: !!m.disabledReason, 'aria-pressed': sel ? 'true' : 'false', title: m.disabledReason || (m.type + ' \u00b7 ' + m.category + (m.power ? ' \u00b7 ' + m.power + ' power' : '')), 'aria-keyshortcuts': String(m.index + 1), on: { pointerenter: (ev) => ev.pointerType === 'mouse' && this.flashTargets(this.moveHits(bt, side, slot, m)), focus: (ev) => ev.target.matches(':focus-visible') && this.flashTargets(this.moveHits(bt, side, slot, m)), mouseleave: () => this.flashTargets([]), blur: () => this.flashTargets([]), click: () => this.pickMove(d, slot, a, m, advance) } }, [
                        h('span', { class: 'bx-mv-top' }, [this.typeIcon(m.type), h('strong', { class: 'mv-name', text: m.name }), this.catImg(m.category, h('span', { class: 'bx-cat cat-' + slug(m.category), title: m.category, 'aria-hidden': 'true' }))]),
                        lines.length ? h('span', { class: 'bx-pvs' }, lines) : null,
                        m.disabledReason ? h('span', { class: 'sim-why', text: m.disabledReason }) : null,
                        h('span', { class: 'bx-mv-bot' }, [m.power ? h('span', { class: 'mv-pwr', text: 'BP ' + m.power }) : h('span', { class: 'mv-pwr', text: m.category || 'Status' }), h('span', { class: 'mv-pp', text: 'PP ' + m.pp + '/' + m.maxPp })])]);
                    if (act && !m.disabledReason) kb.moves[m.index] = card; return card;
                });
                if (a.struggle) { const st = this.btn('Struggle', () => { d.slots[slot] = { kind: 'move', moveIndex: -1, target: null, mega: false, tera: false, dynamax: false }; advance(); this.render(); }, { class: 'sim-btn move-btn bx-move' }); moves.push(st); if (act) kb.moves.push(st); }
                const pt = d.pendingTarget && d.pendingTarget.slot === slot ? d.pendingTarget : null;
                const targets = pt ? h('div', { class: 'bx-targets bx-targets-inline', role: 'status', 'aria-live': 'polite' }, [
                    h('span', { class: 'bx-tlbl', text: 'Click a highlighted target on the field for ' + pt.move.name }),
                    this.btn('Cancel', () => { d.pendingTarget = null; this.render(); }, { class: 'sim-btn bx-tcancel' })
                ]) : null;
                const sw = req.bench.map((b) => {
                    const chosen = dec && dec.kind === 'switch' && dec.teamIdx === b.teamIdx; const used = d.slots.some((x, j) => j !== slot && x && x.kind === 'switch' && x.teamIdx === b.teamIdx);
                    return this.h('button', { type: 'button', class: 'sim-btn bench-btn' + (chosen ? ' sel' : ''), disabled: !a.canSwitch || used || b.hp <= 0, 'aria-pressed': chosen ? 'true' : 'false', title: a.canSwitch ? '' : 'Cannot switch', 'aria-label': 'Switch to ' + b.name + ' (' + b.hp + '/' + b.maxHp + ')',
                        on: { click: () => { d.slots[slot] = { kind: 'switch', teamIdx: b.teamIdx }; d.pendingTarget = null; d.sw = false; advance(); this.render(); } } }, [benchSprite(b), h('span', { class: 'bench-txt' }, [h('strong', { text: b.name }), h('small', { text: b.hp + '/' + b.maxHp + ' HP' })])]);
                });
                const teraSub = a.teraType || 'Terastallize';
                const teraBadge = a.teraType ? this.teraTypeImg(a.teraType, 'bt-tera-badge', h('span', { class: 'bx-ticon mvt-' + slug(a.teraType), title: 'Tera ' + a.teraType })) : null;
                const toggles = (a.canMega || a.canTera || a.canDynamax) ? [
                    a.canMega ? mkBig('mega', 'mega.png', 'MEGA', this.displaySpeciesName(a.megaForme), d.mega === slot, (on) => { d.mega = on ? slot : null; if (on) { if (d.tera === slot) d.tera = null; if (d.dynamax === slot) d.dynamax = null; } if (dec && dec.kind === 'move') { dec.mega = on; if (on) { dec.tera = false; dec.dynamax = false; } } this.render(); }) : null,
                    a.canTera ? mkBig('tera', 'tera.png', 'TERA', teraSub, d.tera === slot, (on) => { d.tera = on ? slot : null; if (on) { if (d.mega === slot) d.mega = null; if (d.dynamax === slot) d.dynamax = null; } if (dec && dec.kind === 'move') { dec.tera = on; if (on) { dec.mega = false; dec.dynamax = false; } } this.render(); }, teraBadge) : null,
                    a.canDynamax ? mkBig('dynamax', 'dynamax.png', 'DYNAMAX', '3 Turns', d.dynamax === slot, (on) => { d.dynamax = on ? slot : null; d.pendingTarget = null; if (on) { if (d.mega === slot) d.mega = null; if (d.tera === slot) d.tera = null; } if (dec && dec.kind === 'move') { dec.dynamax = on; if (on) { dec.mega = false; dec.tera = false; } } this.render(); }) : null] : null;
                return h('fieldset', { class: 'sim-slot', hidden: !act }, [head, h('div', { class: 'bx-moves' }, moves), targets,
                    h('div', { class: 'bx-bench', hidden: !(act && d.sw) }, sw.length ? sw : h('p', { class: 'sim-muted', text: 'No Pokemon to switch to.' })),
                    toggles ? h('div', { class: 'ch-toggles', hidden: !act }, toggles) : null]);
            });
            this._selHits = [];
            req.active.forEach((a, k) => {
                const dec = d.slots[k]; if (!a || !dec || dec.kind !== 'move') return;
                const m = a.moves.find((x) => x.index === dec.moveIndex); if (!m) return;
                this._selHits.push(...(dec.target ? [dec.target] : this.moveHits(bt, side, k, m)));
            });
            const ready = req.active.every((a, slot) => !a || d.slots[slot]);
            const cur = req.active[d.tab];
            const tabs = h('div', { class: 'bx-tabs', role: 'tablist', 'aria-label': 'Choose which Pokemon to command' }, req.active.map((a, slot) => (!a ? null : this.h('button', { type: 'button', role: 'tab', 'aria-selected': slot === d.tab ? 'true' : 'false', class: 'bx-tab' + (slot === d.tab ? ' on' : '') + (d.slots[slot] ? ' done' : ''), on: { click: () => { d.tab = slot; d.pendingTarget = null; this.render(); } } }, [
                this.spriteImg(bt.sides[side].active[slot].speciesRec.Name, { class: 'bx-tab-img', alt: '' }, null, false, bt.sides[side].active[slot].shiny),
                h('span', { class: 'bx-tab-t' }, [h('strong', { text: this.displaySpeciesName(bt.sides[side].active[slot] && bt.sides[side].active[slot].speciesRec ? bt.sides[side].active[slot].speciesRec.Name : a.name) }), h('small', { text: d.slots[slot] ? '\u2713 ' + this.describe(a, d.slots[slot], bt, side) + (d.mega === slot ? ' \u00b7 Mega' : '') + (d.tera === slot ? ' \u00b7 Tera' : '') + (d.dynamax === slot ? ' \u00b7 Dynamax' : '') : 'Choose an action' })])]))));
            const swBtn = this.h('button', { type: 'button', class: 'sim-btn bx-act' + (d.sw ? ' on' : ''), 'aria-expanded': d.sw ? 'true' : 'false', disabled: !cur || !cur.canSwitch || !req.bench.length, title: cur && !cur.canSwitch ? 'Cannot switch' : 'Switch (S)', on: { click: () => { d.sw = !d.sw; d.expert = false; this.render(); } } }, [h('span', { class: 'bx-ic', text: '\u21c4' }), 'SWITCH']);
            const infoBtn = this.h('button', { type: 'button', class: 'sim-btn bx-act bx-info' + (this.showPreview ? ' on' : ''), 'aria-pressed': this.showPreview ? 'true' : 'false', 'aria-label': 'Damage preview', title: 'Damage preview: shows each move\u2019s damage range and KO chance', on: { click: () => { this.showPreview = !this.showPreview; this.render(); } } }, [h('span', { class: 'bx-ic', text: '\u24d8' })]);
            const go = this.btn([h('span', { text: 'GO' }), h('kbd', { text: 'ENTER' })], () => { const c = req.active.map((a, slot) => (a ? d.slots[slot] : null)); this.submit(side, c); }, { class: 'sim-btn primary confirm-btn bx-go', disabled: !ready, 'aria-label': 'Confirm turn' });
            const clear = this.btn('Clear', () => { this.draft = null; this.render(); }, { class: 'bx-hintbtn' });
            kb.sw = swBtn; kb.go = go; kb.clear = clear;
            this._prompt = d.pendingTarget ? 'Choose a target for ' + d.pendingTarget.move.name + '.' : ready ? 'Ready! Press GO to start the turn.' : 'What will ' + (cur ? cur.name : 'your Pokemon') + ' do?';
            return h('div', { class: 'bx-choose' }, [flash, tabs, slotsUi, h('div', { class: 'bx-actrow' }, [swBtn, infoBtn, go]),
                h('div', { class: 'bx-hints' }, [h('span', {}, [h('kbd', { text: '1\u20134' }), ' Moves']), h('span', {}, [h('kbd', { text: 'S' }), ' Switch']), h('span', {}, [h('kbd', { text: 'Esc' }), ' ', clear])])]);
        }
        pickMove(d, slot, a, m, advance) {
            if (m.needsTarget && m.targets.length > 1) { d.pendingTarget = { slot, move: m }; d.slots[slot] = null; this.render(); return; }
            d.slots[slot] = { kind: 'move', moveIndex: m.index, target: m.needsTarget && m.targets.length ? m.targets[0] : null, mega: d.mega === slot, tera: d.tera === slot, dynamax: d.dynamax === slot }; d.pendingTarget = null; d.sw = false; if (advance) advance(); this.render();
        }
        describe(a, dec, bt, side) {
            if (dec.kind === 'forced') return 'locked move';
            if (dec.kind === 'switch') return 'switch to ' + bt.sides[side].team[dec.teamIdx].name;
            const mv = dec.moveIndex === -1 ? 'Struggle' : a.moves[dec.moveIndex].name; const t = dec.target ? bt.sides[dec.target.side].active[dec.target.slot] : null;
            return mv + (t ? ' -> ' + t.name : '') + (dec.mega ? ' + Mega' : '') + (dec.tera ? ' + Tera' : '') + (dec.dynamax ? ' + Dynamax' : '');
        }
        /** Keyboard: 1-4 pick a move, S switch, Esc clear, Enter confirm, Space play/pause replay, Left/Right turn step, R restart replay, ? shortcuts hint. */
        onKey(e) {
            if (!e || e.ctrlKey || e.metaKey || e.altKey) return;
            const t = e.target; const tag = t && t.tagName ? String(t.tagName).toLowerCase() : ''; if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
            const k = e.key;
            if (k === '?') {
                this._showKeys = !this._showKeys;
                this.render();
                return;
            }
            if (this.screen === 'replay' && this.replayer) {
                const r = this.replayer, bt = r.battle;
                if (k === ' ') { e.preventDefault(); this.toggleReplayPlay(); return; }
                if (k === 'ArrowLeft') { e.preventDefault(); this.replayJump(() => r.toTurn(Math.max(0, bt.turn - 1))); return; }
                if (k === 'ArrowRight') { e.preventDefault(); if (!r.atEnd) { this.stopReplay(); this.advanceReplay(); } return; }
                if (k === 'r' || k === 'R') { e.preventDefault(); this.replayJump(() => r.toTurn(0)); return; }
            }
            if (this.busy) return;
            if (this.screen !== 'battle' || !this._kb) return;
            const kb = this._kb;
            if (/^[1-4]$/.test(k)) { const c = kb.moves[Number(k) - 1]; if (c && !c.disabled) { e.preventDefault(); c.click(); } }
            else if (k === 's' || k === 'S') { if (kb.sw && !kb.sw.disabled) { e.preventDefault(); kb.sw.click(); } }
            else if (k === 'Escape') { if (kb.clear) { e.preventDefault(); kb.clear.click(); } }
            else if (k === 'Enter' && tag !== 'button') { if (kb.go && !kb.go.disabled) { e.preventDefault(); kb.go.click(); } }
        }

        // -------------------------------------------------------------- turn log
        /** Turns that have log lines; [{turn, entries}] (rng lines are left out, and so are this turn's lines that the playback has not reached yet: see revealLog). */
        logTurns(bt) {
            const out = []; bt.log.forEach((e) => { if (e.kind === 'rng' || (this._hidden && this._hidden.has(e))) return; const t = e.turn || 0; let g = out[out.length - 1]; if (!g || g.turn !== t) { g = { turn: t, entries: [] }; out.push(g); } g.entries.push(e); });
            return out;
        }
        /** Raw engine entries of one turn -> readable rows: "Name > [Move]" followed by "Target -NN% KO (2x, crit)", other lines as plain notes. */
        logRows(bt, entries, own) {
            const h = this.h.bind(this); const rows = []; let cur = null; let fl = {};
            const sideOf = (uid) => (uid ? Number(String(uid).split(':')[0]) : null);
            const monOf = (uid) => { if (!uid) return null; const sd = bt.sides[sideOf(uid)]; return sd ? ((sd.team || sd.bring || []).find((m) => m.uid === uid) || null) : null; };
            const badge = (sd) => (sd === null || sd === undefined || Number.isNaN(sd) ? null : h('span', { class: 'bx-who ' + (sd === own ? 'you' : 'foe'), text: sd === own ? 'You' : 'Foe' }));
            const mtype = (name) => { try { const r = bt.data.move(name); return r ? (r.type || r.Type || '') : ''; } catch (e) { return ''; } };
            entries.forEach((e) => {
                if (e.kind === 'turn') return;
                if (e.kind === 'move' && e.move) {
                    const nm = e.text.indexOf(' used ') > 0 ? e.text.slice(0, e.text.indexOf(' used ')) : e.text; const sd = sideOf(e.mon);
                    cur = { sd, nm, move: e.move, type: mtype(e.move), kids: [] }; fl = {}; rows.push({ t: 'move', r: cur }); return;
                }
                if (e.kind === 'hit' && cur && (e.mult || e.crit)) { if (e.crit) fl.crit = true; if (e.mult) fl.mult = e.mult; return; }
                if (e.kind === 'damage' && cur && e.mon && /lost \d+ HP!/.test(e.text)) {
                    const m = monOf(e.mon); const pct = m && m.maxHp ? Math.max(1, Math.round((e.amount || 0) / m.maxHp * 100)) : null;
                    cur.kids.push({ name: m ? m.name : e.text.split(' lost ')[0], pct, mult: fl.mult, crit: fl.crit, ko: false, sd: sideOf(e.mon) }); fl = {}; return;
                }
                if (e.kind === 'faint') {
                    const nm = e.text.replace(/ fainted!$/, ''); const k = cur && cur.kids.length ? cur.kids[cur.kids.length - 1] : null;
                    if (k && k.name === nm && !k.ko) { k.ko = true; return; } rows.push({ t: 'note', kind: 'faint', text: e.text, sd: sideOf(e.mon) }); return;
                }
                if (e.kind === 'hit' && /^(A critical hit|It's (super|not very))/.test(e.text)) return;
                if (e.kind !== 'move') cur = e.kind === 'switch' ? null : cur;
                rows.push({ t: 'note', kind: e.kind, text: e.text, sd: sideOf(e.mon) });
            });
            return rows.map((x) => {
                if (x.t === 'note') {
                    const isSec = /terrain|weather|recoil|heal|drain|boost|stat|fell|rose|leftovers|burn|poison|toxic|hazard|stealth|spikes/i.test(x.text || '');
                    const grpCls = x.kind === 'switch' ? ' sub-switch' : isSec ? ' sub-sec' : '';
                    return h('div', { class: 'bx-ev note log-' + x.kind + grpCls }, [badge(x.sd), h('span', { text: x.text })]);
                }
                const r = x.r; const tc = slug(r.type);
                const isPri = /^fake out$/i.test(r.move || '');
                return h('div', { class: 'bx-ev move ' + (r.sd === own ? 'you' : 'foe') + (isPri ? ' sub-prio' : '') }, [
                    h('div', { class: 'bx-ev-head' }, [badge(r.sd), h('strong', { class: 'bx-ev-name', text: r.nm }), h('span', { class: 'bx-arrow', text: '\u25b8' }), h('span', { class: 'bx-pill' + (tc ? ' mvt-' + tc : ''), text: r.move })]),
                    r.kids.map((k) => h('div', { class: 'bx-ev-kid' }, [h('u', { text: k.name }), h('span', { class: 'bx-dmg', text: k.pct === null ? 'hit' : '\u2212' + k.pct + '%' }), k.ko ? h('span', { class: 'bx-ko sure', text: 'KO' }) : null,
                        (k.mult && k.mult !== 1) || k.crit ? h('span', { class: 'bx-mult', text: '(' + [k.mult && k.mult !== 1 ? (k.mult > 1 ? k.mult + '\u00d7' : k.mult === 0.5 ? '\u00bd\u00d7' : '\u00bc\u00d7') : null, k.crit ? 'crit' : null].filter(Boolean).join(', ') + ')' }) : null]))]);
            });
        }
        /** Log panel: one turn at a time with prev/next arrows and a LIVE badge; the latest turn is shown unless you browse back. */
        viewLog(bt, own) {
            const h = this.h.bind(this); const turns = this.logTurns(bt); if (!turns.length) return h('section', { class: 'bx-log', 'aria-label': 'Battle log' }, h('p', { class: 'sim-muted', text: 'Nothing has happened yet.' }));
            let idx = this.logTurn == null ? turns.length - 1 : turns.findIndex((g) => g.turn === this.logTurn); if (idx < 0) idx = turns.length - 1;
            const live = idx === turns.length - 1; const g = turns[idx]; const go = (i) => { this.logTurn = i >= turns.length - 1 ? null : turns[Math.max(0, i)].turn; this.render(); };
            return h('section', { class: 'bx-log', 'aria-label': 'Battle log' }, [
                h('div', { class: 'bx-log-head' }, [h('h3', { text: g.turn ? 'Turn ' + g.turn : 'Start' }), h('span', { class: 'sim-spacer' }),
                    this.btn('\u25c0', () => go(idx - 1), { class: 'sim-btn bx-nav', disabled: idx === 0, 'aria-label': 'Earlier turn in the log' }),
                    this.btn('LIVE', () => go(turns.length - 1), { class: 'sim-btn bx-live' + (live ? ' on' : ''), 'aria-label': live ? 'Showing the latest turn' : 'Jump to the latest turn', 'aria-pressed': live ? 'true' : 'false' }),
                    this.btn('\u25b6', () => go(idx + 1), { class: 'sim-btn bx-nav', disabled: live, 'aria-label': 'Later turn in the log' })]),
                h('div', { class: 'bx-log-body', role: 'log', 'data-log': '1', tabindex: '0' }, (() => { const rows = this.logRows(bt, g.entries, own == null ? 0 : own); return rows.length ? rows : h('p', { class: 'sim-muted', text: live ? 'Pick your moves, then press GO.' : 'Nothing happened this turn.' }); })())]);
        }

        // -------------------------------------------------------------- result / replay
        refreshCoachViews(toggleHint) {
            if (this.screen === 'result' && this._coachReportHost && this.session && this.session.ended) {
                this._coachReportHost.textContent = '';
                const el = this.viewCoachAnalysis(this.session.battle, (this.session.humanSides()[0] || 0));
                if (el) this._coachReportHost.appendChild(el);
                return;
            }
            if ((this.screen === 'battle' || this.screen === 'preview') && this._coachHintHost) {
                this._coachHintHost.textContent = '';
                const box = this.viewCoachHintBox();
                if (box) this._coachHintHost.appendChild(box);
                if (toggleHint && this.root && this.root.querySelectorAll) {
                    const btns = this.root.querySelectorAll('.bx-coach-btn');
                    for (let i = 0; i < btns.length; i++) {
                        const b = btns[i];
                        if (b.classList) b.classList[this.coachHintOpen ? 'add' : 'remove']('on');
                        b.textContent = this.coachHintOpen ? 'Hide Hint' : 'Coach Hint';
                        if (b.setAttribute) b.setAttribute('aria-expanded', this.coachHintOpen ? 'true' : 'false');
                    }
                }
            }
        }
        viewCoachHintWrap() {
            const host = this.h('div', { 'data-coach-hint': '1' });
            this._coachHintHost = host;
            const box = this.viewCoachHintBox();
            if (box) host.appendChild(box);
            return host;
        }
        viewCoachHintBox() {
            if (!this.coach || this.coach.mode !== 'hint' || !this.coachHintOpen) return null;
            const h = this.h.bind(this);
            const cur = this.coach.currentHint;
            if (!cur) return h('div', { class: 'bx-coach-hint' }, h('span', { class: 'sim-muted', text: 'Coach AI analyzing position…' }));
            const wp = Math.round((cur.winProb || 0.5) * 100);
            return h('div', { class: 'bx-coach-hint' }, [
                h('div', { class: 'bx-coach-hint-head' }, [
                    h('strong', { text: 'Live Coach (' + (cur.engine || this.coach.coachName) + ')' }),
                    h('span', { class: 'sim-verdict ' + (wp >= 55 ? 'v-best' : wp <= 40 ? 'v-mistake' : 'v-alternative'), text: 'Win est: ' + wp + '%' })
                ]),
                h('ul', { class: 'bx-coach-opts' }, (cur.topOptions || []).map((o, idx) => h('li', { class: 'bx-coach-opt' + (idx === 0 ? ' top' : '') }, [
                    h('span', { text: (idx + 1) + '. ' + o.desc }),
                    h('span', { class: 'sim-muted', text: Math.round((o.winProb || 0.5) * 100) + '%' })
                ])))
            ]);
        }
        viewCoachAnalysis(b, own) {
            if (!this.coach || !this.coach.enabled) return null;
            const h = this.h.bind(this);
            const rep = this.coach.summary({ winner: b.winner, turns: b.turn });
            const c = rep.counts;
            const rows = rep.turns.filter((r) => this.coachFilter === 'all' || (r.verdict !== 'Best' && r.verdict !== 'Good'));
            const pctStr = (x) => Math.round((x || 0) * 100) + '%';
            const routeBox = h('div', { class: 'sim-coach-route' }, [
                h('div', {}, [
                    h('strong', { text: 'Same-Seed ' + (rep.shadow.won ? 'Winning Route' : 'Route Search') + ' (' + rep.coachName + '): ' }),
                    h('span', { text: rep.shadow.comparison })
                ]),
                rep.shadow.finished && !rep.shadow.searching && rep.shadow.replay
                    ? this.btn(rep.shadow.won ? 'Watch Winning Route Replay' : 'Watch Best Line Replay', () => this.loadReplay(JSON.stringify(rep.shadow.replay)), { class: 'sim-btn' + (rep.shadow.won ? ' primary' : '') })
                    : null
            ]);
            const kpis = h('div', { class: 'sim-kpis' }, [
                this.kpiCard('Move Accuracy', rep.accuracy + '%', `${rep.totalDecisions} evaluated decisions`, rep.accuracy >= 80 ? 'up' : rep.accuracy <= 60 ? 'down' : ''),
                this.kpiCard('Play Quality', `${c.Best} Best`, `${c.Inaccuracy} Inacc · ${c.Mistake} Mistake · ${c.Blunder} Blunder`, c.Blunder > 0 ? 'down' : 'up'),
                rep.preview ? this.kpiCard('Team Preview', rep.preview.verdict, `You: ${rep.preview.playerDesc}`, rep.preview.verdict === 'Best' ? 'up' : '') : null
            ].filter(Boolean));
            const graph = rep.turns.length ? h('div', { class: 'sim-coach-graph' }, [
                h('div', { class: 'sim-outcome-head' }, [
                    h('strong', { text: 'Estimated Win Probability by Turn' }),
                    h('span', { class: 'sim-muted', text: rep.turningPoints.length ? 'Biggest swings: ' + rep.turningPoints.map((tp) => `T${tp.turn} (-${Math.round(tp.delta * 100)}%)`).join(', ') : 'Clean execution — no major swings' })
                ]),
                h('div', { class: 'sim-coach-bars' }, rep.turns.map((r) => {
                    const wp = Math.max(4, Math.min(100, Math.round((r.playerWinProb || r.winProb || 0.5) * 100)));
                    const vCls = 'v-' + String(r.verdict || 'best').toLowerCase();
                    return h('div', { class: 'sim-coach-col ' + vCls, title: `Turn ${r.turn}: ${wp}% (${r.verdict})` }, [
                        h('span', { class: 'sim-hist-num', text: wp + '%' }),
                        h('div', { class: 'sim-coach-well' }, h('div', { class: 'sim-coach-bar', style: 'height:' + wp + '%' })),
                        h('span', { class: 'sim-coach-lbl', text: r.reqType === 'preview' ? 'Lead' : 'T' + r.turn })
                    ]);
                }))
            ]) : null;
            const table = rows.length ? h('div', { class: 'sim-table-wrap' }, h('table', { class: 'sim-table' }, [
                h('thead', {}, h('tr', {}, ['Turn', 'Situation', 'Your Play', 'Coach Top Line', 'Win% / Swing', 'Verdict'].map((t) => h('th', { scope: 'col', text: t })))),
                h('tbody', {}, rows.map((r) => h('tr', {}, [
                    h('th', { scope: 'row', text: r.reqType === 'preview' ? 'Preview' : 'Turn ' + r.turn + (r.reqType === 'switch' ? ' (Sw)' : '') }),
                    h('td', { text: r.board ? `${r.board.own} vs ${r.board.foe}` : '—' }),
                    h('td', { text: r.playerDesc }),
                    h('td', { text: r.coachDesc }),
                    h('td', { text: `${pctStr(r.winProb)} ${r.delta > 0.01 ? '(\u2212' + pctStr(r.delta) + ')' : ''}` }),
                    h('td', {}, h('span', { class: 'sim-verdict v-' + String(r.verdict || 'pending').toLowerCase(), text: r.verdict }))
                ])))
            ])) : h('p', { class: 'sim-muted', text: this.coachFilter === 'issues' ? 'No inaccuracies, mistakes, or blunders found.' : 'No decisions recorded.' });

            return h('section', { class: 'sim-coach-report', 'aria-label': 'Live Coach post-match analysis' }, [
                h('div', { class: 'sim-coach-head' }, [
                    h('h3', { text: 'Live Coach Post-Match Analysis' + (rep.busy ? ' (finishing…)' : '') }),
                    h('div', { class: 'sim-filter-pills' }, [['all', 'All turns (' + rep.turns.length + ')'], ['issues', 'Mistakes & Blunders']].map(([k, lbl]) =>
                        h('button', { type: 'button', class: 'sim-btn sim-pill' + (this.coachFilter === k ? ' sel' : ''), text: lbl, on: { click: () => { this.coachFilter = k; this.refreshCoachViews(); } } })
                    ))
                ]),
                routeBox,
                kpis,
                graph,
                table
            ]);
        }
        /** Win / loss / draw card. `solo` is the player's own result; a hotseat match names the winner instead. */
        endCard(bt, own, solo) {
            const h = this.h.bind(this);
            const tie = bt.winner === 'tie'; const lost = !tie && bt.winner !== own;
            const text = tie ? 'It’s a tie.' : solo ? (lost ? 'You lost' : 'You won!') : bt.sides[bt.winner].name + ' won!';
            const kicker = tie ? 'DRAW MATCH' : solo ? (lost ? 'DEFEAT' : 'VICTORY') : 'MATCH COMPLETE';
            const kind = tie ? 'tie' : (solo ? (lost ? 'loss' : 'win') : 'win');
            const node = h('div', { class: 'bx-end' + (kind === 'loss' ? ' lost' : kind === 'tie' ? ' tie' : ' won') }, [
                h('span', { class: 'bx-end-kicker', text: kicker }),
                h('h2', { text: text, 'data-autofocus': '1', tabindex: '-1' }),
                h('div', { class: 'bx-end-meta' }, [
                    h('span', { class: 'bx-end-pill', text: 'Turns: ' + bt.turn }),
                    h('span', { class: 'bx-end-pill', text: 'Seed: ' + bt.seed })
                ])
            ]);
            return { tie, lost, kind, node };
        }
        /** Gold celebration, a cold defeat, or a quiet draw. Plays once per battle. */
        showEnding(scene, bt, own, kind) {
            const cls = kind === 'tie' ? 'bx-draw' : kind === 'loss' ? 'bx-defeat' : 'bx-victory';
            if (scene.classList) scene.classList.add(cls); else scene.className += ' ' + cls;
            const key = (this.screen === 'replay' ? 'replay:' : 'live:') + bt.seed + ':' + bt.winner;
            if (this._endSting !== key) { this._endSting = key; this.blip(kind === 'tie' ? 'tie' : kind); }
            const fx = this.win.MoveFX; if (fx && !this.reduced && scene.animate) fx.ending(scene, kind, own);
        }
        viewResult() {
            if (!this.session.ended && this.viewEarlyEnd) return this.viewEarlyEnd(); const h = this.h.bind(this); const s = this.session; const b = s.battle;
            const hum = s.humanSides(); const own = hum.length ? hum[0] : this.actingSide();
            const solo = hum.length === 1 || s.mode !== 'hotseat';
            this._nextHp = {}; this._kb = null; const scene = this.arena(VM.battleView(b, this.viewer()), own); this.prevHp = this._nextHp;
            const end = this.endCard(b, own, solo);
            scene.appendChild(end.node);
            this.showEnding(scene, b, own, end.kind);
            const actions = h('div', { class: 'sim-actions' }, [this.btn('Rematch (same teams, same seed)', () => this.start(), { class: 'sim-btn primary' }), this.btn('New seed rematch', () => { this.seed = VM.randomSeed(); this.start(); }), this.btn('Export log', () => this.download('battle-log.txt', s.exportLog(true))),
                this.btn('Export replay', () => this.download('battle-replay.json', JSON.stringify(s.exportReplay()), 'application/json')), this.btn('Watch replay', () => this.loadReplay(JSON.stringify(s.exportReplay()))), this.btn('Back to setup', () => this.go('setup'))]);
            const missing = b.unimplemented.length ? h('details', {}, [h('summary', { text: b.unimplemented.length + ' effects used in this battle are not implemented yet' }), h('ul', {}, b.unimplemented.map((u) => h('li', { text: u.kind + ': ' + u.name })))]) : null;
            const coachHost = h('div', { 'data-coach-report': '1' });
            this._coachReportHost = coachHost;
            const coachEl = this.viewCoachAnalysis(b, own);
            if (coachEl) coachHost.appendChild(coachEl);
            return h('div', { class: 'sim-screen sim-bt bx' }, [h('div', { class: 'bx-app' }, [h('div', { class: 'bx-left' }, [scene, this.dock(this.lastLine(b), scene.getAttribute('data-scene'))]),
                h('aside', { class: 'bx-cmd', 'aria-label': 'Result and battle log' }, [h('section', { class: 'bx-choices' }, [this.viewMatchExtras ? this.viewMatchExtras(b, own) : null, this.resultActions ? this.resultActions(actions) : actions, missing]), this.viewLog(b, own)])]), coachHost]);
        }
        loadReplay(text) { const json = JSON.parse(text); this.replayPlaying = false; this.replayer = new VM.ReplayPlayer(this.env, this.data, json); this.logLimit = 0; this._endSting = null; this.go('replay'); }
        /** Stop auto-playing the replay. */
        stopReplay() { this.replayPlaying = false; }
        /** Toggle automatic turn-by-turn replay playback. */
        toggleReplayPlay() {
            const r = this.replayer;
            if (!r || r.atEnd) { this.replayPlaying = false; this.render(); return; }
            this.replayPlaying = !this.replayPlaying;
            this.render();
            if (this.replayPlaying) this.runReplayLoop();
        }
        async runReplayLoop() {
            const r = this.replayer;
            if (this._replayLoopActive || !r) return;
            this._replayLoopActive = true;
            try {
                while (this.replayPlaying && this.screen === 'replay' && this.replayer === r && !r.atEnd) {
                    if (this.busy) { await new Promise((res) => setTimeout(res, 120)); continue; }
                    await this.advanceReplay();
                    if (!this.replayPlaying || this.screen !== 'replay' || this.replayer !== r || r.atEnd) break;
                    await new Promise((res) => setTimeout(res, Math.max(150, 450 / (this.speed || 1))));
                }
            } finally {
                this._replayLoopActive = false;
                if (this.replayer === r && r.atEnd && this.replayPlaying) {
                    this.replayPlaying = false;
                    if (this.screen === 'replay') this.render();
                }
            }
        }
        /** Jump the replay without playing it (start, back, or straight to the end). */
        replayJump(fn) {
            this.stopReplay();
            if (this.busy || !this.replayer) return;
            fn(); this.logTurn = null; this.render();
        }
        /** Step one decision forward and play that slice the same way a live turn plays: move, hit, faint, then the result. */
        async advanceReplay() {
            const r = this.replayer;
            if (!r || r.atEnd || this.busy) return;
            const bt = r.battle;
            const scene = this.root && this.root.querySelector && this.root.querySelector('.bx-scene');
            const before = bt.log.length;
            try { r.stepTurn(); } catch (e) { this.stopReplay(); this.say(e.message); this.logTurn = null; this.render(); return; }
            const entries = bt.log.slice(before).filter((e) => e.kind !== 'rng');
            const fx = this.win.MoveFX;
            const live = fx && !this.reduced && scene && scene.animate && scene.isConnected && entries.length;
            if (!live) { this.logTurn = null; this.render(); return; }
            this.busy = true; this._playScene = scene; this._playReplay = r; this._hidden = new Set(entries);
            const joined = entries.map((e) => e.text).join(' ');
            this.playSfxForLog(joined);
            try { await this.playback(scene, bt, entries); } catch (e) { /* a broken effect should not freeze the replay */ }
            this.busy = false; this._hidden = null; this._playReplay = null;
            if (this.screen !== 'replay' || this.replayer !== r) return;
            if (r.atEnd) this.replayPlaying = false;
            this.logTurn = null; this.render();
        }
        viewReplay() {
            const h = this.h.bind(this); const r = this.replayer; const bt = r.battle; const v = VM.battleView(bt, null);
            this._nextHp = {}; this._kb = null; const scene = this.arena(v, 0); this.prevHp = this._nextHp;
            if (!(bt.ended && r.atEnd) && this._endSting && String(this._endSting).indexOf('replay:') === 0) this._endSting = null;
            if (bt.ended && r.atEnd) {
                const end = this.endCard(bt, 0, true);
                scene.appendChild(end.node);
                this.showEnding(scene, bt, 0, end.kind);
            }
            const playing = !!this.replayPlaying && !r.atEnd;
            const totalTurns = Math.max(bt.turn, (r.replay && Array.isArray(r.replay.turns) ? r.replay.turns.length : bt.turn));
            const scrubber = h('input', { type: 'range', class: 'bx-scrubber', min: '0', max: String(Math.max(1, totalTurns)), step: '1', value: String(Math.min(bt.turn, Math.max(1, totalTurns))), 'aria-label': 'Scrub replay turn' });
            scrubber.addEventListener('change', () => this.replayJump(() => r.toTurn(Number(scrubber.value) || 0)));
            const nav = h('div', { class: 'bx-replay-wrap' }, [
                h('div', { class: 'bx-actrow bx-replay' }, [
                    this.btn('\u23ee', () => this.replayJump(() => r.toTurn(0)), { class: 'sim-btn bx-act bx-icon-btn', title: 'Start (R)', 'aria-label': 'To start' }),
                    this.btn('\u25c0', () => this.replayJump(() => r.toTurn(Math.max(0, bt.turn - 1))), { disabled: bt.turn <= 0, class: 'sim-btn bx-act bx-icon-btn', title: 'Previous turn (Left)', 'aria-label': 'Previous turn' }),
                    this.btn(playing ? '\u23f8' : '\u25b6', () => this.toggleReplayPlay(), { disabled: r.atEnd, class: 'sim-btn primary bx-act bx-go bx-icon-btn', title: 'Play / Pause (Space)', 'aria-label': playing ? 'Pause' : 'Play', 'aria-pressed': String(playing) }),
                    this.btn('\u25b6\ufe0e|', () => { this.stopReplay(); this.advanceReplay(); }, { disabled: r.atEnd, class: 'sim-btn bx-act bx-icon-btn', title: 'Next turn (Right)', 'aria-label': 'Next turn', 'data-autofocus': '1' }),
                    this.btn('\u23ed', () => this.replayJump(() => r.finish()), { disabled: r.atEnd, class: 'sim-btn bx-act bx-icon-btn', title: 'End', 'aria-label': 'To end' })
                ]),
                h('div', { class: 'bx-scrub-row' }, [scrubber, h('span', { class: 'bx-scrub-lbl', text: 'Turn ' + bt.turn + '/' + totalTurns })])
            ]);
            const keysHint = this._showKeys ? h('div', { class: 'bx-keys-pop', role: 'tooltip' }, [
                'Space: Play/Pause · \u2190/\u2192: Turn · R: Restart · 1\u20134: Move · Double-click field: Skip anim'
            ]) : null;
            return h('div', { class: 'sim-screen sim-bt bx', style: '--bx-spd:' + (1 / this.speed) }, [
                h('div', { class: 'bt-bar' }, [
                    this.btn('\u2039 Back', () => { this.stopReplay(); this.go('setup'); }, { class: 'sim-btn' }),
                    h('strong', { class: 'bt-turn', text: 'Replay · Turn ' + bt.turn + (r.atEnd ? ' (End)' : '') }),
                    h('span', { class: 'sim-muted', text: 'Seed ' + r.replay.seed }),
                    h('span', { class: 'sim-spacer' }),
                    this.btn('?', () => { this._showKeys = !this._showKeys; this.render(); }, { class: 'sim-btn bx-icon-btn', title: 'Shortcuts & skip hint (?)', 'aria-label': 'Keyboard shortcuts', 'aria-pressed': String(!!this._showKeys) })
                ]),
                keysHint,
                h('div', { class: 'bx-app' }, [h('div', { class: 'bx-left' }, [scene, this.dock(this.lastLine(bt), scene.getAttribute('data-scene'))]), h('aside', { class: 'bx-cmd', 'aria-label': 'Replay controls and battle log' }, [h('section', { class: 'bx-choices' }, nav), this.viewLog(bt, 0)])])]);
        }
    }
    function require_validate(app, slots) { return require_team().validateTeam(app.data, slots); }
    function require_team() { return (typeof module === 'object' && module.exports) ? require('../team.js') : (typeof Sim !== 'undefined' ? Sim.Team : globalThis.Sim.Team); }
    return App;
});
