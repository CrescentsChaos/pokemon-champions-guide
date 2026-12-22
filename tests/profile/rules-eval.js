'use strict';
/**
 * A small evaluator for Firebase Realtime Database security rules (the subset database.rules.json uses), so the tests can run the REAL rules file
 * against the REAL client code. Semantics follow the documented behaviour: .read/.write grant access when true at the path or any ancestor,
 * .validate must hold at every existing node on the written path and below, $wildcards bind the key, root/data/newData/now/auth are available,
 * newData reflects the whole multi-path update while data/root are the state before it.
 */
const fs = require('fs'); const path = require('path');
const RULES = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'database.rules.json'), 'utf8')).rules;

// string helpers used inside rule expressions
const sp = String.prototype;
if (!sp.matches) Object.defineProperty(sp, 'matches', { value(re) { return re.test(String(this)); }, configurable: true });
if (!sp.contains) Object.defineProperty(sp, 'contains', { value(x) { return String(this).indexOf(x) >= 0; }, configurable: true });
if (!sp.beginsWith) Object.defineProperty(sp, 'beginsWith', { value(x) { return String(this).indexOf(x) === 0; }, configurable: true });
if (!sp.endsWith2) Object.defineProperty(sp, 'endsWith2', { value(x) { return String(this).endsWith(x); }, configurable: true });

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function getAt(root, parts) { let n = root; for (const p of parts) { if (n === null || typeof n !== 'object' || !(p in n)) return undefined; n = n[p]; } return n; }
function setAt(root, parts, value) {
    if (!parts.length) return value && typeof value === 'object' ? value : {};
    let n = root; for (let i = 0; i < parts.length - 1; i++) { if (typeof n[parts[i]] !== 'object' || n[parts[i]] === null) n[parts[i]] = {}; n = n[parts[i]]; }
    const last = parts[parts.length - 1]; if (value === null || value === undefined) delete n[last]; else n[last] = value; return root;
}

class Snap {
    constructor(root, parts) { this.root = root; this.parts = parts; }
    _v() { const v = getAt(this.root, this.parts); return v === undefined ? null : v; }
    val() { const v = this._v(); return v === null || typeof v !== 'object' ? v : clone(v); }
    exists() { return this._v() !== null; }
    child(p) { return new Snap(this.root, this.parts.concat(String(p).split('/').filter(Boolean))); }
    parent() { return new Snap(this.root, this.parts.slice(0, -1)); }
    hasChild(p) { return this.child(p).exists(); }
    hasChildren(list) { const v = this._v(); if (v === null || typeof v !== 'object') return false; return list ? list.every((k) => v[k] !== undefined && v[k] !== null) : Object.keys(v).length > 0; }
    isString() { return typeof this._v() === 'string'; }
    isNumber() { return typeof this._v() === 'number'; }
    isBoolean() { return typeof this._v() === 'boolean'; }
    getPriority() { return null; }
}

const cache = new Map();
function compile(expr, vars) {
    const key = vars.join(',') + '|' + expr; let f = cache.get(key);
    if (!f) { f = new Function('auth', 'now', 'root', 'data', 'newData', ...vars, 'return (' + expr + ');'); cache.set(key, f); }
    return f;
}
function evalRule(rule, ctx, vars) {
    if (rule === true || rule === false) return rule;
    try {
        const names = Object.keys(vars);
        return !!compile(rule, names)(ctx.auth, ctx.now, ctx.rootSnap, ctx.data, ctx.newData, ...names.map((k) => vars[k]));
    } catch (e) { throw new Error('rule error: ' + e.message + ' in ' + String(rule).slice(0, 120)); }
}
function childRule(node, key, vars) {
    if (node && Object.prototype.hasOwnProperty.call(node, key) && !key.startsWith('.')) return { node: node[key], vars };
    if (!node) return null;
    const w = Object.keys(node).find((k) => k[0] === '$');
    if (w) return { node: node[w], vars: Object.assign({}, vars, { [w]: key }) };
    return null;
}
const mk = (oldRoot, newRoot, parts, auth, now) => ({ auth, now, rootSnap: new Snap(oldRoot, []), data: new Snap(oldRoot, parts), newData: new Snap(newRoot, parts) });

/** Returns null when allowed, otherwise a reason string. writes: [[parts, value], ...] applied atomically. */
function checkWrite(oldRoot, writes, auth, now, rules) {
    rules = rules || RULES;
    let newRoot = clone(oldRoot) || {};
    writes.forEach(([parts, value]) => { newRoot = setAt(newRoot, parts, clone(value)); });
    for (const [parts, value] of writes) {
        // 1. authorisation: a .write rule that is true at the path or an ancestor
        let node = rules, vars = {}, ok = false;
        for (let i = 0; i <= parts.length && node; i++) {
            if (node['.write'] !== undefined && evalRule(node['.write'], mk(oldRoot, newRoot, parts.slice(0, i), auth, now), vars)) { ok = true; break; }
            if (i === parts.length) break;
            const c = childRule(node, parts[i], vars); node = c && c.node; vars = c ? c.vars : vars;
        }
        if (!ok) return 'write denied at /' + parts.join('/');
        // 2. validation along the path and under it
        node = rules; vars = {};
        for (let i = 0; i <= parts.length && node; i++) {
            const here = parts.slice(0, i); const exists = getAt(newRoot, here) !== undefined && getAt(newRoot, here) !== null;
            if (node['.validate'] !== undefined && exists && !evalRule(node['.validate'], mk(oldRoot, newRoot, here, auth, now), vars)) return 'validation failed at /' + here.join('/');
            if (i === parts.length) break;
            const c = childRule(node, parts[i], vars); if (!c) { node = null; break; } node = c.node; vars = c.vars;
        }
        if (node && value !== null && value !== undefined) { const why = validateBelow(node, vars, parts, newRoot, oldRoot, auth, now); if (why) return why; }
    }
    return null;
}
function validateBelow(rule, vars, parts, newRoot, oldRoot, auth, now) {
    const v = getAt(newRoot, parts);
    if (v === null || typeof v !== 'object') return null;
    for (const k of Object.keys(v)) {
        const c = childRule(rule, k, vars); if (!c) continue;
        const here = parts.concat(k);
        if (c.node['.validate'] !== undefined && !evalRule(c.node['.validate'], mk(oldRoot, newRoot, here, auth, now), c.vars)) return 'validation failed at /' + here.join('/');
        const why = validateBelow(c.node, c.vars, here, newRoot, oldRoot, auth, now); if (why) return why;
    }
    return null;
}
function checkRead(oldRoot, parts, auth, now, rules) {
    rules = rules || RULES; let node = rules, vars = {};
    for (let i = 0; i <= parts.length && node; i++) {
        if (node['.read'] !== undefined && evalRule(node['.read'], mk(oldRoot, oldRoot, parts.slice(0, i), auth, now), vars)) return null;
        if (i === parts.length) break;
        const c = childRule(node, parts[i], vars); node = c && c.node; vars = c ? c.vars : vars;
    }
    return 'read denied at /' + parts.join('/');
}
module.exports = { checkWrite, checkRead, RULES, getAt, setAt, clone };
