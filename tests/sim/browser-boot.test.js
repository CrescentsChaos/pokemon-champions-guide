'use strict';
/** Runs the inlined scripts of simulator/simulator-standalone.html in a browser-like sandbox (globals, no require/module) and checks the app boots and starts a battle. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const { execFileSync } = require('child_process');

test('standalone page boots in a browser-like global environment and reaches the setup and preview screens', async () => {
    execFileSync(process.execPath, [path.join(__dirname, '..', '..', 'scripts', 'build-sim-standalone.js')]);
    const html = fs.readFileSync(path.join(__dirname, '..', '..', 'simulator', 'simulator-standalone.html'), 'utf8');
    const scripts = [...html.matchAll(/<script>\n?([\s\S]*?)<\/script>/g)].map((m) => m[1].replace(/<\\\/script/g, '</script'));
    class El { constructor(t) { this.tag = t; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this._t = ''; this.value = ''; this.checked = false; this.disabled = false; }
        setAttribute(k, v) { this.attrs[k] = v; } appendChild(c) { this.children.push(c); return c; } addEventListener(e, f) { (this.listeners[e] = this.listeners[e] || []).push(f); }
        set textContent(v) { this.children = []; this._t = String(v); } get textContent() { return this._t + this.children.map((c) => c.textContent).join(''); }
        focus() {} querySelector() { return null; } click() { (this.listeners.click || []).forEach((f) => f({})); } }
    const root = new El('div'), announce = new El('div');
    const doc = { getElementById: (id) => (id === 'sim-root' ? root : id === 'sim-announce' ? announce : null), createElement: (t) => new El(t), createTextNode: (t) => ({ textContent: t }), body: new El('body') };
    const sandbox = { document: doc, console, setTimeout, clearTimeout, location: { search: '', pathname: '/simulator/' }, history: { replaceState() {} },
        localStorage: { getItem: () => null }, matchMedia: () => ({ matches: false }), Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL() {} } };
    sandbox.window = sandbox; vm.createContext(sandbox);
    scripts.forEach((code, i) => vm.runInContext(code, sandbox, { filename: 'inline-script-' + i }));
    await new Promise((r) => setTimeout(r, 50));
    assert.ok(sandbox.Sim && sandbox.Sim.Engine && sandbox.Sim.App && sandbox.Sim.ViewModel, 'Sim namespace modules registered as browser globals');
    assert.ok(root.textContent.includes('Battle setup'), 'setup screen rendered: ' + root.textContent.slice(0, 120));
    const app = sandbox.simApp; assert.ok(app);
    app.start(); assert.equal(app.screen, 'preview', 'default teams (best teams) are legal and start a battle: ' + app.errors.join('; '));
});
