'use strict';
/** In-memory store with Realtime Database behaviour (nulls and empty objects vanish, atomic update). For tests and dry runs. */
function createMemoryStore(initial) {
    let root = clean(initial || {}) || {};
    const parts = (p) => String(p || '').split('/').filter(Boolean);
    function clean(v) {
        if (v === undefined) throw new Error('undefined is not a database value');
        if (v === null || typeof v !== 'object') return v;
        const out = {};
        Object.keys(v).forEach((k) => { const c = clean(v[k]); if (c !== null) out[k] = c; });
        return Object.keys(out).length ? out : null;
    }
    const read = (p) => parts(p).reduce((n, k) => (n && typeof n === 'object' && k in n ? n[k] : null), root);
    function write(p, v) {
        const k = parts(p), stack = [root];
        let node = root;
        for (let i = 0; i < k.length - 1; i++) { if (!node[k[i]] || typeof node[k[i]] !== 'object') node[k[i]] = {}; node = node[k[i]]; stack.push(node); }
        if (v === null) delete node[k[k.length - 1]]; else node[k[k.length - 1]] = v;
        for (let i = stack.length - 1; i > 0; i--) if (!Object.keys(stack[i]).length) delete stack[i - 1][k[i - 1]];
    }
    // like the real database, objects with mostly consecutive number keys are read back as arrays
    function asRead(v) {
        if (v === null || typeof v !== 'object') return v;
        const k = Object.keys(v), out = {};
        k.forEach((x) => { out[x] = asRead(v[x]); });
        if (k.length && k.every((x) => /^\d+$/.test(x)) && Math.max(...k.map(Number)) < 2 * k.length) return Array.from({ length: Math.max(...k.map(Number)) + 1 }, (_, i) => (i in out ? out[i] : null));
        return out;
    }
    const copy = (v) => (v === null || v === undefined ? null : asRead(JSON.parse(JSON.stringify(v))));
    const tick = () => new Promise((r) => setImmediate(r)); // lets concurrent callers interleave, like a network would
    return {
        async get(p) { await tick(); return copy(read(p)); },
        async update(up) { const ks = Object.keys(up); ks.forEach((a) => ks.forEach((b) => { if (b.startsWith(a + '/')) throw new Error('update paths overlap: ' + a + ' and ' + b); })); const list = Object.keys(up).map((k) => [k, clean(up[k])]); await tick(); list.forEach(([k, v]) => write(k, copy(v))); },
        async transaction(p, fn) { await tick(); const next = fn(copy(read(p))); if (next === undefined) return { committed: false, value: copy(read(p)) }; write(p, clean(next)); return { committed: true, value: copy(read(p)) }; },
        dump: () => copy(root)
    };
}
module.exports = { createMemoryStore };
