'use strict';
const H = require('./helpers.js');
const { MockServer, SV } = require('./mock-rtdb.js');
const Online = require('../../js/online/net.js');
const VM = (() => { const S = H.loadSim(); globalThis.Sim = globalThis.Sim || {}; Object.assign(globalThis.Sim, { PRNG: S.PRNG, Data: S.Data, Paste: S.Paste, Team: S.Team, Engine: S.Engine, RandomBot: S.RandomBot }); return require('../../js/sim/ui/viewmodel.js'); })();

const S = H.loadSim(); const data = H.makeData(S.Data);
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > (ms || 4000)) throw new Error('timed out waiting for ' + (what || 'condition')); await sleep(5); } }

/** One browser: lobby/match objects plus a session driven by a bot of our choosing. */
class Client {
    constructor(server, uid, name, opts) {
        this.server = server; this.uid = uid; this.name = name; this.db = server.client(uid); this.storage = (opts && opts.storage) || memStorage();
        this.team = H.makeTeam((opts && opts.teamOffset) || 0, name + ' team'); this.rngSeed = (opts && opts.rngSeed) || name;
        this.events = []; this.autoplay = !(opts && opts.autoplay === false); this.session = null; this.match = null;
    }
    lobby() { return new Online.Lobby({ db: this.db, uid: this.uid, name: this.name, serverTs: SV }); }
    async openMatch(mid, o) {
        const m = new Online.Match({ db: this.db, mid, uid: this.uid, serverTs: SV, storage: this.storage, timers: !!(o && o.timers) });
        await m.load(); this.match = m;
        ['result', 'cheat', 'error', 'my-timeout', 'presence'].forEach((ev) => m.on(ev, (x) => this.events.push([ev, x])));
        await m.publishTeam(this.team);
        const teams = await m.waitTeams(3000);
        await this.build(teams);
        return m;
    }
    async build(teams) {
        const m = this.match; const rng = new S.PRNG('drv:' + this.rngSeed);
        const setup = { seed: m.meta.seed, mode: 'online', localSide: m.side, rules: m.rules, teams: [{ name: m.names[0], slots: teams[0].slots }, { name: m.names[1], slots: teams[1].slots }] };
        const sess = new VM.Session(S.env, data, setup, { net: m }); this.session = sess;
        const drive = () => {
            if (!this.autoplay || sess.battle.ended) return;
            if (sess.humanSides().length) { const r = sess.autoChoose(); if (r && !r.ok) throw new Error('auto choice rejected: ' + r.error); setImmediate(drive); }
        };
        this.drive = drive;
        sess.onBot = () => { setImmediate(drive); };
        await m.attach(sess);
        setImmediate(drive);
    }
}
async function matchTwo(server, a, b, mode, ra, rb) {
    const la = a.lobby(), lb = b.lobby(); const got = [];
    la.on('matched', (x) => got.push(['a', x.mid])); lb.on('matched', (x) => got.push(['b', x.mid]));
    la.on('error', (e) => { throw e; }); lb.on('error', (e) => { throw e; });
    await la.queueUp(mode, ra); await lb.queueUp(mode, rb);
    await until(() => got.length >= 2, 6000, 'both players matched');
    const mids = new Set(got.map((g) => g[1])); if (mids.size !== 1) throw new Error('players got different matches: ' + JSON.stringify(got));
    return got[0][1];
}
module.exports = { H, S, VM, data, Online, MockServer, SV, Client, matchTwo, until, sleep, memStorage };
