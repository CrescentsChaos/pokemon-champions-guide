'use strict';
/** Battlefield props + layered field effects. Pure logic and a fake-DOM render, no assets/*.json needed. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const Props = require('../../js/sim/props.js');
const App = require('../../js/sim/ui/app.js');
const VM = require('../../js/sim/ui/viewmodel.js');

const view = (field, sides, turn) => ({ turn: turn || 1, field: Object.assign({ weather: null, terrain: null, rooms: [] }, field), sides: sides || [{ conds: {} }, { conds: {} }] });
const keys = (list) => list.map((p) => p.key + (p.side ? ':' + p.side : ''));

test('nothing but decor shows on a clear field', () => {
    Props.reset();
    const k = keys(Props.resolve(view({}), 0));
    assert.deepEqual(k.filter((x) => !x.startsWith('decor-')), []);
});

test('weather, terrain and rooms overlap (several room props at once)', () => {
    Props.reset();
    const k = keys(Props.resolve(view({ weather: 'rain', terrain: 'grassy', rooms: ['trickRoom', 'gravity'] }), 0));
    ['weather-rain', 'terrain-grassy', 'terrain-grassy-own', 'room-trickRoom', 'room-gravity'].forEach((x) => assert.ok(k.includes(x), x));
    assert.ok(!k.includes('weather-sun') && !k.includes('room-magicRoom'));
});

test('side conditions are placed per side, foe copy mirrored, own = the viewer', () => {
    Props.reset();
    const v = view({}, [{ conds: { reflect: 3 } }, { conds: { spikes: 2, stealthRock: 1 } }]);
    const list = Props.resolve(v, 0);
    const refl = list.filter((p) => p.key === 'side-reflect'); assert.equal(refl.length, 1); assert.equal(refl[0].side, 'own'); assert.equal(refl[0].flip, false);
    const sp = list.find((p) => p.key === 'side-spikes'); assert.equal(sp.side, 'foe'); assert.equal(sp.flip, true); assert.equal(sp.count, 2);
    // viewing from the other seat swaps own/foe
    const swapped = Props.resolve(v, 1); assert.equal(swapped.find((p) => p.key === 'side-reflect').side, 'foe'); assert.equal(swapped.find((p) => p.key === 'side-spikes').side, 'own');
});

test('matches(): all / any / not / turnAtLeast / unknown layers fall back', () => {
    const ctx = { weather: 'rain', terrain: 'electric', rooms: ['gravity'], turn: 4, conds: {} };
    assert.ok(Props.matches({ all: [{ weather: 'rain' }, { terrain: 'electric' }] }, ctx));
    assert.ok(!Props.matches({ all: [{ weather: 'rain' }, { terrain: 'grassy' }] }, ctx));
    assert.ok(Props.matches({ any: [{ weather: 'sun' }, { room: 'gravity' }] }, ctx));
    assert.ok(Props.matches({ not: { weather: 'sun' } }, ctx));
    assert.ok(Props.matches({ turnAtLeast: 4 }, ctx) && !Props.matches({ turnAtLeast: 5 }, ctx));
    assert.ok(Props.matches(undefined, ctx));
});

test('png art replaces the placeholder by name, and a custom file wins over the defaults', () => {
    Props.reset(); const rain = (v) => Props.resolve(view({ weather: 'rain' }), 0).find((p) => p.key === 'weather-rain');
    assert.deepEqual(rain().urls.map((u) => u.split('/').pop()), ['weather-rain.png', 'weather-rain.webp', 'weather-rain.gif', 'weather-rain.jpg', 'weather-rain.svg']);
    Props.markFailed('../assets/props/weather-rain.png'); assert.equal(rain().urls[0].split('/').pop(), 'weather-rain.webp'); // failed urls are not retried
    Props.reset().configure({ overrides: { 'weather-rain': { file: 'cloud.png' } } }); assert.equal(rain().urls[0].split('/').pop(), 'cloud.png'); assert.ok(rain().urls.some((u) => /weather-rain\.svg$/.test(u)));
    Props.reset();
});

test('configure(): override file/position, disable, add a new prop, change base, turn everything off', () => {
    Props.reset().configure({ base: 'x/props', overrides: { 'weather-rain': { file: 'cloud.png', w: 50 } }, disable: ['decor-rock'],
        props: [{ key: 'decor-lamp', file: 'lamp.png', layer: 'back', x: 5, y: 5, w: 5, label: 'LAMP' }] });
    const list = Props.resolve(view({ weather: 'rain' }), 0);
    const rain = list.find((p) => p.key === 'weather-rain'); assert.equal(rain.url, 'x/props/cloud.png'); assert.equal(rain.w, 50);
    assert.ok(!list.some((p) => p.key === 'decor-rock')); assert.ok(list.some((p) => p.key === 'decor-lamp' && p.url === 'x/props/lamp.png'));
    Props.configure({ enabled: false }); assert.deepEqual(Props.resolve(view({ weather: 'rain' }), 0), []);
    Props.reset();
});

test('every default prop has a placeholder file in assets/props and sane geometry', () => {
    Props.reset();
    Props.definitions().forEach((d) => {
        assert.ok(fs.existsSync(path.join(__dirname, '..', '..', 'assets', 'props', d.file || d.key + '.svg')), 'missing placeholder for ' + d.key);
        assert.ok(Props.LAYERS.includes(d.layer), d.key + ' layer'); assert.ok(Props.ANIMS.includes(d.anim), d.key + ' anim');
    });
    Props.resolve(view({ weather: 'sun', terrain: 'psychic', rooms: Props.ROOMS }, [{ conds: Object.fromEntries(Props.SIDE_CONDS.map((c) => [c, 1])) }, { conds: Object.fromEntries(Props.SIDE_CONDS.map((c) => [c, 1])) }]), 0)
        .forEach((p) => { assert.ok(p.w > 0 && p.h > 0 && Number.isFinite(p.x) && Number.isFinite(p.y), p.key); });
});

test('fieldState(): raw keys, Cloud Nine hides weather, only truthy side conditions', () => {
    const bt = { field: { weather: 'rain', terrain: 'misty', trickRoom: 3, gravity: 0, wonderRoom: 0, magicRoom: 2 }, effectiveWeather: () => null,
        sides: [{ cond: { reflect: 4, spikes: 0 } }, { cond: { stealthRock: 1 } }] };
    const f = VM.fieldState(bt);
    assert.equal(f.weather, null); assert.equal(f.terrain, 'misty'); assert.deepEqual(f.rooms, ['trickRoom', 'magicRoom']);
    assert.deepEqual(f.sides, [{ reflect: 4 }, { stealthRock: 1 }]);
});

// ---- fake DOM: the arena renders the right layers and falls back to a placeholder when an image fails
class El {
    constructor(t) { this.tag = t; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this._text = ''; }
    setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return this.attrs[k]; }
    appendChild(c) { this.children.push(c); return c; } addEventListener(e, f) { (this.listeners[e] = this.listeners[e] || []).push(f); }
    set textContent(v) { this.children = []; this._text = String(v); } get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
}
class Txt { constructor(t) { this.t = t; } get textContent() { return this.t; } }
const walk = (e) => [e].concat(...(e.children || []).map((c) => (c.children ? walk(c) : [c])));
const doc = { createElement: (t) => new El(t), createTextNode: (t) => new Txt(t) };
const mon = (i) => ({ uid: 'u' + i, side: i % 2, slot: 0, name: 'Mon' + i, spriteName: 'Garchomp', hpPct: 100, hp: 100, maxHp: 100, boosts: {}, volatiles: [], types: ['Water'], fainted: false });

function arenaFor(field, sides, scene) {
    const app = new App({ doc, root: new El('div'), env: {}, data: { builds: [], bestTeams: {} }, win: {} }); app.scene = scene || 'auto'; app.props = Props.reset();
    const v = { turn: 2, seed: 's', field: Object.assign({ weather: null, terrain: null, rooms: [] }, field), badges: { field: [], sides: [[], []] },
        sides: [{ idx: 0, name: 'A', active: [mon(0)], bench: [], conds: (sides && sides[0]) || {} }, { idx: 1, name: 'B', active: [mon(1)], bench: [], conds: (sides && sides[1]) || {} }] };
    return app.arena(v, 0);
}
const cls = (root, c) => walk(root).filter((e) => e instanceof El && (e.className || '').split(' ').includes(c));

test('arena: weather + terrain + two rooms each get their own layer element and scene classes', () => {
    const a = arenaFor({ weather: 'hail', terrain: 'electric', rooms: ['trickRoom', 'wonderRoom'] });
    const c = a.className.split(' ');
    ['w-hail', 't-electric', 'r-trickRoom', 'r-wonderRoom', 'sc-snow'].forEach((x) => assert.ok(c.includes(x), x));
    assert.equal(cls(a, 'wx-hail').length, 1); assert.equal(cls(a, 'tr-electric').length, 1); assert.equal(cls(a, 'rm-trickRoom').length + cls(a, 'rm-wonderRoom').length, 2);
});

test('arena: backdrop follows weather in AUTO, manual choice wins, sun gets the day sky', () => {
    assert.ok(arenaFor({ weather: 'sun' }).className.includes('sc-day'));
    assert.ok(arenaFor({ weather: 'rain' }).className.includes('sc-storm'));
    assert.ok(arenaFor({ weather: 'strongwinds' }).className.includes('sc-dusk'));
    assert.ok(arenaFor({ weather: 'sun' }, null, 'cave').className.includes('sc-cave'));
    assert.ok(arenaFor({}).className.includes('sc-meadow'));
});

test('arena: props render into their layers and a failed image flips to the labelled placeholder', () => {
    const a = arenaFor({ weather: 'rain' }, [{ reflect: 2 }, { spikes: 3 }]);
    assert.equal(cls(a, 'pl-sky')[0].children.length, 1); // rain cloud
    const refl = walk(a).find((e) => e instanceof El && e.attrs['data-prop'] === 'side-reflect'); assert.ok(refl);
    const spikes = walk(a).find((e) => e instanceof El && e.attrs['data-prop'] === 'side-spikes'); assert.ok(spikes.className.includes('flip') && spikes.textContent.includes('3'));
    const img = refl.children[0]; assert.ok(/props\/side-reflect\.png$/.test(img.attrs.src), 'png is tried first');
    for (let i = 0; i < 4; i++) { img.listeners.error[0](); assert.ok(!refl.className.includes('missing')); } // webp, gif, jpg, svg
    assert.ok(/side-reflect\.svg$/.test(img.attrs.src), 'svg placeholder is the last candidate');
    img.listeners.error[0](); assert.ok(refl.className.includes('missing') && img.className.includes('bad'));
});
