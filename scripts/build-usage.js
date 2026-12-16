/* Builds js/sim/ai/hybrid/usage.json, the real-usage prior for the Hybrid AI's opponent model.
 *
 *   node scripts/build-usage.js                          live: GET /api/rankings + /api/battle/:format/:name for every ranked Pokemon
 *   node scripts/build-usage.js --top 120 --season M6    only the first 120 of a season's ladder
 *   node scripts/build-usage.js --from assets/battle_data  offline: read saved API responses (see below)
 *
 * Options: --format Doubles|Singles (default Doubles)  --season <name> (default Current)  --top <n>  --delay <ms between requests, default 120>
 *          --out <file> (default js/sim/ai/hybrid/usage.json)  --from <dir>
 *
 * --from <dir> reads <dir>/rankings.json (the /api/rankings response, optional) and one JSON file per Pokemon named <showdownId>.json or <Name>.json,
 * each holding the /api/battle response ({ rows: [...] }), a bare row array or rows grouped by category. Sub-folders <dir>/<format>/ are searched too.
 * Rows are { category: move|item|ability|nature|teammate|spread|lead, name, percentage_value } as in pokemon_champions_battle_data_api.md.
 * Row parsing lives in js/sim/ai/hybrid/usage.js, so the script and the simulator agree on every spread / percentage format.
 */
const fs = require('fs'), path = require('path');
const UsageModel = require('../js/sim/ai/hybrid/usage.js');
const root = path.join(__dirname, '..'), BASE = 'https://championsbattledata.com';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
const FORMAT = /^s/i.test(arg('format', 'Doubles')) ? 'Singles' : 'Doubles', SEASON = arg('season', 'Current'), TOP = +arg('top', 0) || Infinity, DELAY = +arg('delay', 120), FROM = arg('from', null);
const OUT = path.resolve(root, arg('out', 'js/sim/ai/hybrid/usage.json'));
const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) { const r = await fetch(url, { headers: { accept: 'application/json' } }); if (!r.ok) throw new Error(r.status + ' ' + url); return r.json(); }

function readLocal(dir, rank) {
  const sub = [dir, path.join(dir, FORMAT)].filter((d) => fs.existsSync(d)), files = new Map();
  sub.forEach((d) => fs.readdirSync(d).forEach((f) => { if (/\.json$/i.test(f) && !/^rankings/i.test(f)) files.set(norm(f.replace(/\.json$/i, '')), path.join(d, f)); }));
  const ids = rank ? rank.map((e) => e.showdownId || norm(e.name)) : [...files.keys()];
  return { ids, read: (id) => (files.has(norm(id)) ? JSON.parse(fs.readFileSync(files.get(norm(id)), 'utf8')) : null) };
}

(async () => {
  let rankings = null;
  if (FROM) { const f = path.resolve(root, FROM, 'rankings.json'); if (fs.existsSync(f)) rankings = JSON.parse(fs.readFileSync(f, 'utf8')); }
  else rankings = await getJson(BASE + '/api/rankings?format=' + FORMAT + '&season=' + encodeURIComponent(SEASON));
  const list = rankings && Array.isArray(rankings.rankings) ? rankings.rankings.slice().sort((a, b) => a.position - b.position).slice(0, TOP) : null;
  const out = { format: FORMAT, season: (rankings && rankings.season) || SEASON, fetchedAt: new Date().toISOString(), source: FROM ? 'local:' + FROM : BASE, species: {} };
  let ok = 0, skipped = 0;
  const put = (id, name, rank, res) => {
    const e = UsageModel.entryFromRows(res); if (!e.items.length && !e.moves.length && !e.spreads.length) { skipped++; return; }
    const lim = (a, n) => a.slice(0, n).map(([k, p]) => [k, Math.round(p * 10) / 10]);
    out.species[norm(id)] = { name, rank, lead: e.lead, items: lim(e.items, 8), abilities: lim(e.abilities, 4), moves: lim(e.moves, 12), natures: lim(e.natures, 5), teammates: lim(e.teammates, 12),
      spreads: e.spreads.slice(0, 6).map((s) => ({ evs: s.evs, nature: s.nature, p: Math.round(s.p * 10) / 10 })) };
    ok++;
  };
  if (FROM) {
    const L = readLocal(path.resolve(root, FROM), list);
    L.ids.forEach((id, i) => { const res = L.read(id); const e = list && list[i]; if (res) put(id, (e && (e.battleName || e.name)) || res.pokemon || id, e ? e.position : i + 1, res); else skipped++; });
  } else {
    if (!list) throw new Error('the rankings response had no "rankings" array');
    for (const e of list) {
      try { put(e.showdownId || norm(e.name), e.battleName || e.name, e.position, await getJson(BASE + '/api/battle/' + FORMAT + '/' + encodeURIComponent(e.showdownId || norm(e.name)) + (SEASON !== 'Current' ? '?season=' + encodeURIComponent(SEASON) : ''))); }
      catch (err) { skipped++; console.log('skip', e.name, '-', err.message); }
      await sleep(DELAY);
    }
  }
  if (!ok) throw new Error('no usage rows found: nothing written');
  fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify(out));
  const spreadsParsed = Object.values(out.species).filter((s) => s.spreads.length).length, leads = Object.values(out.species).filter((s) => s.lead != null).length;
  console.log(`wrote ${path.relative(root, OUT)}: ${ok} species (${skipped} skipped), ${spreadsParsed} with parsed spreads, ${leads} with a lead rate, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
  if (spreadsParsed < ok * 0.5) console.log('WARNING: most spread rows did not parse; open usage.js parseSpread() and add your format.');
  if (!leads) console.log('note: the data has no lead-rate category, so lead prediction keeps using the heuristic plans only.');
})().catch((e) => { console.error(e.message); process.exit(1); });
