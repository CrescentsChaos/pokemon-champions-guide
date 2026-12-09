/**
 * Seeded PRNG (mulberry32). Pure logic, no DOM. Same seed => same sequence.
 * UMD: Node (module.exports) and browser (window.Sim.PRNG).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.PRNG = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function normalizeSeed(seed) {
        if (typeof seed === 'number' && Number.isFinite(seed)) return (seed >>> 0);
        const str = String(seed == null ? '' : seed);
        let h = 2166136261 >>> 0; // FNV-1a so text seeds ("abc") work too
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        return h >>> 0;
    }

    class PRNG {
        constructor(seed) {
            this.seed = seed;
            this.state = normalizeSeed(seed);
            this.calls = 0;
        }
        /** float in [0,1) */
        next() {
            this.calls++;
            this.state = (this.state + 0x6D2B79F5) >>> 0;
            let t = this.state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        }
        /** integer in [0, n) */
        int(n) {
            if (!(n > 0)) throw new Error('PRNG.int needs n > 0, got ' + n);
            return Math.floor(this.next() * n);
        }
        /** true with probability num/den */
        chance(num, den) {
            if (num >= den) { this.next(); return true; }
            return this.int(den) < num;
        }
        pick(arr) { return arr[this.int(arr.length)]; }
        shuffle(arr) {
            const a = arr.slice();
            for (let i = a.length - 1; i > 0; i--) {
                const j = this.int(i + 1);
                const t = a[i]; a[i] = a[j]; a[j] = t;
            }
            return a;
        }
    }
    PRNG.normalizeSeed = normalizeSeed;
    return PRNG;
});
