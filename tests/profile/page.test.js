'use strict';
/** The real profile page (profile/index.html scripts) in jsdom, reading and writing a database that enforces database.rules.json. */
let JSDOM = null; try { JSDOM = require('jsdom').JSDOM; } catch (e) { /* optional */ }
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('fs'); const path = require('path');
const { RulesServer } = require('./mockdb.js'); const { SV } = require('../online/mock-rtdb.js'); const { playBattle, slotsOf } = require('./helpers.js');
const A = require('../../js/profile/analysis.js'); const Store = require('../../js/profile/store.js'); const Social = require('../../js/profile/social.js');
const root = path.join(__dirname, '..', '..'); const skip = JSDOM ? false : 'jsdom is not installed';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > (ms || 5000)) throw new Error('timed out waiting for ' + what); await sleep(15); } }

const html = fs.readFileSync(path.join(root, 'profile/index.html'), 'utf8');
const scripts = Array.from(html.matchAll(/<script src="\.\.\/(js\/[^"]+)"><\/script>/g)).map((m) => m[1].split('?')[0]).filter((s) => s !== 'js/main.js' && s !== 'js/theme-boot.js' && s !== 'js/account/account-ui.js');

function page(server, uid, name, opts) {
    opts = opts || {};
    const dom = new JSDOM('<!DOCTYPE html><body><main><div id="pf-root"></div></main></body>', { url: 'https://example.test/profile/' + (opts.query || ''), runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window; w.localStorage.setItem('pcg_acct_hint', '1');
    const listeners = []; const state = { status: 'in', user: { uid, name, anonymous: !!opts.guest, email: 'x@y.z' } };
    w.PCGAccountUI = { core: () => Promise.resolve(), open() { w.__opened = true; }, toast(t, bad) { (w.__toasts = w.__toasts || []).push(t); } };
    w.PCGAccount = { configured: () => true, init: () => Promise.resolve(), state: () => state, onChange: (f) => listeners.push(f), handle: () => Promise.resolve({ db: server.client(uid), serverTs: SV }) };
    w.eval('window.PCGElo = (' + fs.readFileSync(path.join(root, 'js/account/elo.js'), 'utf8').length + ', 0) || undefined;'); // placeholder removed below
    delete w.PCGElo;
    scripts.forEach((s) => { try { w.eval(fs.readFileSync(path.join(root, s), 'utf8') + '\n//# sourceURL=' + s); } catch (e) { throw new Error('loading ' + s + ': ' + e.message); } });
    w.PCGProfileApp.start(w.document.getElementById('pf-root'));
    return { w, dom, text: () => w.document.body.textContent.replace(/\s+/g, ' '), $: (q) => w.document.querySelector(q), $$: (q) => Array.from(w.document.querySelectorAll(q)), go: async (h) => { w.location.hash = '#' + h; w.dispatchEvent(new w.HashChangeEvent('hashchange')); await sleep(30); }, close: () => dom.window.close() };
}
function seed(server) {
    server.root.profiles = { a: { name: 'Alice', created: 1 }, b: { name: 'Bob', created: 1 }, c: { name: 'Cyd', created: 1 } };
    const mkStore = (u, n) => Store.create({ db: server.client(u), uid: u, name: n, serverTs: SV });
    return { a: mkStore('a', 'Alice'), b: mkStore('b', 'Bob'), c: mkStore('c', 'Cyd') };
}
async function recordMany(server, store, n, opp) {
    const lad = { name: 'Alice', rating: 1200, games: 0, wins: 0, losses: 0, ties: 0, peak: 1200, last: 'm', updated: 1 }; server.root.ladder = server.root.ladder || { pvp: {} }; server.root.ladder.pvp = server.root.ladder.pvp || {};
    for (let i = 1; i <= n; i++) {
        const { battle, teams } = playBattle(i, i % 7, (i * 3 + 2) % 12); const before = lad.rating;
        const res = battle.winner === 'tie' ? 'draw' : battle.winner === 0 ? 'win' : 'loss'; const d = res === 'win' ? 12 : res === 'loss' ? -12 : 0; lad.rating += d; lad.peak = Math.max(lad.peak, lad.rating); lad.games++; if (res === 'win') lad.wins++; else if (res === 'loss') lad.losses++; else lad.ties++;
        server.root.ladder.pvp.a = Object.assign({}, lad);
        const rec = A.summarizeBattle(battle, 0, { ts: server.now - (n - i) * 3600000, mode: i % 4 === 0 ? 'practice' : 'ranked', fmt: 'champions-doubles', opp: { name: opp, uid: 'b', rating: 1200 }, rating: i % 4 === 0 ? null : { kind: 'pvp', before, after: lad.rating }, team: { id: A.teamKey(teams[0].slots), sk: A.speciesKey(teams[0].slots), name: 'Alice team' }, durationSec: 200 + i, slots: slotsOf(teams) });
        await store.recordBattle('b' + i, rec, i > n - 3 ? { version: 1, seed: 'x', rules: {}, teams: [], choices: [] } : null);
    }
}

test('visitors and guests see a sign-in prompt, not data', { skip }, async () => {
    const server = new RulesServer(); seed(server); const p = page(server, 'a', 'Alice'); p.w.PCGAccount.state = () => ({ status: 'out', user: null });
    p.w.PCGProfileApp.start(p.$('#pf-root')); await until(() => /Sign in or create an account/.test(p.text()), 3000, 'gate'); assert.ok(!p.$('.pf-tabs'));
    const g = page(server, 'a', 'Alice', { guest: true }); await until(() => /full accounts/.test(g.text()), 3000, 'guest gate'); p.close(); g.close();
});

test('a new member gets a trainer card and an honest empty dashboard', { skip, timeout: 30000 }, async () => {
    const server = new RulesServer(); seed(server); const p = page(server, 'a', 'Alice');
    await until(() => p.$('.pf-hero'), 8000, 'hero'); assert.match(p.text(), /Alice/); assert.match(p.text(), /ID \d{4}-\d{4}-\d{2}/);
    assert.match(p.text(), /Find Ranked Match/); assert.ok(p.$('a.pf-findranked').getAttribute('href').includes('kind=ranked'));
    await until(() => /No ranked online games yet/.test(p.text()) && /No battles recorded yet/.test(p.text()), 5000, 'empty states');
    assert.ok(!/NaN|undefined/.test(p.text()), 'no NaN/undefined on screen'); assert.equal(p.$$('.pf-error').length, 0);
    for (const s of ['history', 'teams', 'stats', 'intel', 'achievements', 'leaderboards', 'tournaments', 'friends', 'settings']) { await p.go(s); await sleep(60); await until(() => !p.$('.pf-skels'), 5000, s + ' to load'); assert.equal(p.$$('.pf-error').length, 0, s + ': ' + p.text().slice(0, 300)); assert.ok(!/NaN|undefined/.test(p.text()), s + ' shows NaN/undefined'); }
    assert.deepEqual(server.denied, [], 'no write was refused'); assert.deepEqual(server.deniedReads, [], 'no read was refused'); p.close();
});

test('a player with history: dashboard, history, stats, intelligence, achievements, boards all show real numbers', { skip, timeout: 120000 }, async () => {
    const server = new RulesServer(); const st = seed(server); await st.a.ensureTrainer(); await st.b.ensureTrainer();
    await st.a.updateTrainer({ region: 'BD', fav: { mon: 'Pikachu', format: 'champions-doubles' } }); await recordMany(server, st.a, 24, 'Bob');
    const sum = await st.a.loadSummary(); const p = page(server, 'a', 'Alice');
    await until(() => p.$('.pf-hero'), 8000, 'hero'); await until(() => /Competitive overview/.test(p.text()) && p.$('.pf-chart'), 8000, 'rating chart');
    assert.ok(p.text().includes(String(server.get(['ladder', 'pvp', 'a', 'rating']))), 'current rating shown'); assert.match(p.text(), new RegExp('Peak rating\\s*' + Number(server.get(['ladder', 'pvp', 'a', 'peak'])).toLocaleString().replace(',', ',?')));
    await until(() => /Global rank\s*#\d/.test(p.text()), 6000, 'global rank'); await until(() => /Welcome back, Alice\./.test(p.text()), 4000, 'welcome');
    assert.equal(p.$$('.pf-recent li').length > 0, true);
    await p.go('history'); await until(() => p.$('.pf-hist-row'), 6000, 'history'); assert.equal(p.$$('.pf-hist-item').length, 24 > 25 ? 25 : 24); assert.ok(p.$$('a.pf-replay').length >= 1, 'recent battles have replay links'); assert.ok(p.$('a.pf-replay').getAttribute('href').startsWith('../simulator/?review='));
    p.$('.pf-hist-row').click(); assert.match(p.text(), /Your team/);
    await p.go('stats'); await until(() => /Pok.mon statistics/.test(p.text()), 6000, 'stats'); assert.match(p.text(), new RegExp('Total battles\\s*' + sum.n)); assert.match(p.text(), /Most used moves/); assert.ok(p.$$('.pf-bars li').length > 5);
    await p.go('intel'); await until(() => /Your performance report/.test(p.text()), 6000, 'intel'); assert.match(p.text(), /24 most recent recorded battles/);
    await p.go('achievements'); await until(() => /Collectibles/.test(p.text()), 6000, 'achievements'); assert.ok(p.$$('.pf-ach.done').length >= 3);
    await p.go('leaderboards'); await until(() => p.$('.pf-board'), 6000, 'leaderboard table'); assert.match(p.$('.pf-board').textContent, /Alice/); assert.ok(p.$('.pf-board tr.is-me'), 'own row highlighted');
    await p.go('teams'); await until(() => /No saved teams/.test(p.text()), 6000, 'teams');
    assert.deepEqual(server.denied, []); assert.deepEqual(server.deniedReads, []); p.close();
});

test('another player\'s profile respects their privacy settings', { skip, timeout: 120000 }, async () => {
    const server = new RulesServer(); const st = seed(server); await st.a.ensureTrainer(); await st.b.ensureTrainer(); await st.c.ensureTrainer(); await recordMany(server, st.a, 6, 'Bob');
    // Alice: stats public, history friends-only (default). Cyd is a stranger.
    const p = page(server, 'c', 'Cyd', { query: '?u=a' }); await until(() => p.$('.pf-hero'), 8000, 'public hero'); assert.match(p.text(), /Alice/); assert.ok(!p.$$('.pf-tab').some((t) => /Settings|Friends|Intelligence/.test(t.textContent)), 'private tabs are hidden');
    await until(() => /Battle record/.test(p.text()), 6000, 'public stats'); await until(() => p.$$('.pf-btn').some((b) => /Add friend/.test(b.textContent)), 6000, 'friend actions');
    await p.go('history'); await until(() => /Private/.test(p.text()), 6000, 'history private'); assert.ok(!p.$('.pf-hist-row'));
    await st.a.updateTrainer({ vis: { stats: 'private' } }); p.w.PCGProfileApp.ctx.refresh(); await p.go('stats'); await until(() => /keeps their statistics private|Private/.test(p.text()), 6000, 'stats private'); assert.ok(!/Total battles/.test(p.text()));
    assert.ok(!p.$$('.pf-hist-row').length); p.close();
    const gone = page(server, 'c', 'Cyd', { query: '?u=zzzzzz' }); await until(() => /Player not found/.test(gone.text()), 8000, 'not found'); gone.close();
});

test('team management and friends through the page', { skip, timeout: 60000 }, async () => {
    const server = new RulesServer(); const st = seed(server); await st.a.ensureTrainer(); await st.b.ensureTrainer();
    await st.a.saveTeam({ name: 'Rain', paste: 'Pelipper\nAbility: Drizzle\n- Surf\n\nGarchomp\n- Earthquake', sp: 'Pelipper,Garchomp', public: true });
    await Social.create({ db: server.client('b'), uid: 'b', name: 'Bob', serverTs: SV, now: () => server.now }).sendRequest('a');
    const p = page(server, 'a', 'Alice'); await until(() => p.$('.pf-hero'), 8000, 'hero'); await until(() => /friend request/.test(p.text()), 6000, 'request notice');
    await p.go('teams'); await until(() => p.$('.pf-team'), 6000, 'team card'); assert.match(p.text(), /Rain/); assert.match(p.text(), /Not used yet/); assert.ok(p.$$('.pf-team .pf-sprites img').length === 2);
    const dup = p.$$('.pf-team button').find((b) => b.textContent === 'Duplicate'); dup.click(); await until(() => p.$$('.pf-team').length === 2, 6000, 'duplicate');
    await p.go('friends'); await until(() => /Friend requests \(1\)/.test(p.text()), 6000, 'requests'); p.$$('button').find((b) => b.textContent === 'Accept').click();
    await until(() => /Friends \(1\)/.test(p.text()), 6000, 'friend added'); assert.equal(server.get(['friends', 'a', 'b']), true); assert.deepEqual(server.denied, []); p.close();
});

module.exports = { page, seed, recordMany, until, sleep };
