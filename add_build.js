// Run with add_build.bat. The JSON files live in the assets/ folder next to this script.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { teamEntry } = require('./js/sim/data.js');

const BUILDS = path.join(__dirname, 'assets', 'builds.json');
const TEAMS = path.join(__dirname, 'assets', 'best_teams.json');

const load = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const backedUp = new Set();
function save(file, text) {
    if (fs.readFileSync(file, 'utf8').includes('\r\n')) text = text.replace(/\n/g, '\r\n');
    if (!backedUp.has(file)) {          // .bak = the file as it was before this run
        fs.copyFileSync(file, file + '.bak');
        backedUp.add(file);
    }
    fs.writeFileSync(file + '.tmp', text);
    fs.renameSync(file + '.tmp', file);
}
// Keeps each team's ID list on one line, like the original file.
const teamsText = teams => '{\n' + Object.entries(teams).map(([format, list]) => {
    const rows = Object.entries(list).map(([n, ids]) => `        ${JSON.stringify(n)}: ${JSON.stringify(ids)}`);
    return `    ${JSON.stringify(format)}: ${rows.length ? '{\n' + rows.join(',\n') + '\n    }' : '{}'}`;
}).join(',\n') + '\n}';

const clean = s => s.toLowerCase().replace(/\s+/g, ' ').trim();

function parseBuild(rawLines) {
    const lines = rawLines.map(l => l.trim()).filter(Boolean);   // stored builds have trailing spaces
    let [head, item = ''] = lines[0].split('@').map(s => s.trim());
    head = head.replace(/\s*\((M|F)\)$/i, '');
    const nick = head.match(/\(([^()]+)\)$/);      // "Nickname (Species)"
    const pokemon = nick ? nick[1].trim() : head;

    const info = { ability: '', tera: '', nature: '', ivs: '', evs: '' };
    const moves = [];
    const stats = s => s.split('/').map(clean).filter(p => p && !p.startsWith('0 ')).sort().join('/');
    for (const line of lines.slice(1)) {
        let m;
        if ((m = line.match(/^-\s*(.+)/))) moves.push(clean(m[1]));
        else if ((m = line.match(/^Ability:(.*)/i))) info.ability = clean(m[1]);
        else if ((m = line.match(/^Tera Type:(.*)/i))) info.tera = clean(m[1]);
        else if ((m = line.match(/^(\w+) Nature$/i))) info.nature = clean(m[1]);
        else if ((m = line.match(/^IVs:(.*)/i))) info.ivs = m[1].split('/').map(clean).sort().join('/');
        else if ((m = line.match(/^EVs:(.*)/i))) info.evs = stats(m[1]);
    }
    // "key" is everything except EVs (Level and Shiny are ignored too)
    const key = [pokemon, item, info.ability, info.tera, info.nature, info.ivs, ...moves.sort()].map(clean).join('|');
    const text = [item ? `${pokemon} @ ${item}` : pokemon, ...lines.slice(1)].join('\n');
    return { pokemon, item: clean(item), ...info, key, text, moveList: moves };
}

// Most similar build of the same Pokemon that has EVs (ties go to the newest)
function closestSpread(p, format, builds) {
    let best = null;
    for (const b of builds) {
        if (clean(b.pokemon) !== clean(p.pokemon)) continue;
        const o = parseBuild(b.build.split('\n'));
        if (!o.evs) continue;
        const score = (o.nature === p.nature ? 6 : 0)      // nature says most about the spread
            + (b.format === format ? 3 : 0)
            + (o.item === p.item ? 3 : 0)
            + (o.ability === p.ability ? 1 : 0)
            + (o.tera === p.tera ? 1 : 0)
            + 2 * p.moveList.filter(m => o.moveList.includes(m)).length;
        if (!best || score >= best.score) {
            best = { score, id: b.id, line: b.build.split('\n').find(l => /^\s*EVs:/i.test(l)).trim() };
        }
    }
    return best;
}

// Merges duplicate builds (in memory). The oldest ID stays, the newest EV spread wins,
// and team and synergy links are moved to the ID that stays.
function mergeDuplicates(builds, teams) {
    const age = b => /^\d+$/.test(b.id) ? Number(b.id) : 0;
    const groups = new Map();
    for (const b of builds) {
        const k = b.format + '|' + parseBuild(b.build.split('\n')).key;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(b);
    }
    const moved = new Map();   // removed ID -> kept ID
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        group.sort((a, b) => age(a) - age(b));
        const [keep, ...extras] = group;
        const withEvs = group.filter(b => parseBuild(b.build.split('\n')).evs).pop();
        if (withEvs) keep.build = withEvs.build;
        keep.isMeta = group.some(b => b.isMeta);
        keep.synergy = group.flatMap(b => b.synergy || []);
        for (const b of extras) moved.set(b.id, keep.id);
        console.log(`MERGED   ${keep.pokemon}: id ${extras.map(b => b.id).join(', ')} into ${keep.id}`);
    }
    if (!moved.size) return 0;

    const to = id => moved.get(id) || id;
    const kept = new Set(moved.values());
    const left = builds.filter(b => !moved.has(b.id));
    for (const b of left) {
        const links = b.synergy || [];
        if (!kept.has(b.id) && !links.some(id => moved.has(id))) continue;
        b.synergy = [...new Set(links.map(to))].filter(id => id !== b.id);
    }
    builds.splice(0, builds.length, ...left);
    for (const list of Object.values(teams)) {
        for (const name of Object.keys(list)) {
            const team = list[name];
            if (Array.isArray(team)) list[name] = team.map(to);
            else for (const key of ['pokemon', 'mustBring', 'include']) {    // trainer is left as written
                if (team[key] !== undefined) team[key] = [...new Set([].concat(team[key]).map(String).map(to))];
            }
        }
    }
    return moved.size;
}

// Splits a paste into one block of lines per Pokemon
function splitTeam(lines) {
    const blocks = [];
    let block = [];
    const end = () => { if (block.length) blocks.push(block); block = []; };
    for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('===')) { end(); continue; }
        if (line.includes('@') && block.length) end();
        block.push(line);
    }
    end();
    return blocks;
}

async function main() {
    // Both files are read before anything is written
    const builds = load(BUILDS);
    const teams = load(TEAMS);
    const merged = mergeDuplicates(builds, teams);
    if (merged) {
        save(BUILDS, JSON.stringify(builds, null, 4));
        save(TEAMS, teamsText(teams));
        console.log(`Removed ${merged} duplicate build(s).\n`);
    }

    const rl = readline.createInterface({ input: process.stdin });
    const input = rl[Symbol.asyncIterator]();
    const readLine = async () => {
        const r = await input.next();
        return r.done ? null : r.value;
    };
    const ask = async q => {
        process.stdout.write(q);
        return ((await readLine()) || '').trim();
    };
    const yes = async q => /^y/i.test(await ask(q + ' (y/N): '));

    console.log('Paste one build or a whole team, then type END on a new line:\n');
    const pasted = [];
    for (let line; (line = await readLine()) !== null && line.trim().toUpperCase() !== 'END';) pasted.push(line);

    const blocks = splitTeam(pasted);
    if (!blocks.length) { console.log('Nothing pasted.'); return rl.close(); }

    const format = /^s/i.test(await ask('Format - [D]oubles or [S]ingles (default D): ')) ? 'Singles' : 'Doubles';
    const meta = await yes('Mark NEW builds as meta?');

    let nextId = Math.max(0, ...builds.map(b => /^\d+$/.test(b.id) ? Number(b.id) : 0)) + 1;
    const index = new Map();   // same format + same key -> newest matching build
    for (const b of builds) index.set(b.format + '|' + parseBuild(b.build.split('\n')).key, b);

    const teamIds = [];
    const count = { added: 0, updated: 0, same: 0, bad: 0 };
    console.log('');
    for (const lines of blocks) {
        const p = parseBuild(lines);
        if (!p.moveList.length) {
            console.log(`SKIPPED  "${lines[0]}" (no moves found)`);
            count.bad++;
            continue;
        }
        const known = builds.find(b => clean(b.pokemon) === clean(p.pokemon));
        if (known) p.text = p.text.replace(p.pokemon, known.pokemon);

        const k = format + '|' + p.key;
        let b = index.get(k);
        if (!b) {
            let note = '';
            if (!p.evs) {
                const near = closestSpread(p, format, builds);
                if (near) {
                    const rows = p.text.split('\n').filter(l => !/^EVs:/i.test(l));
                    const at = rows.findIndex(l => / Nature$/i.test(l) || l.startsWith('-'));
                    rows.splice(at, 0, near.line);
                    p.text = rows.join('\n');
                    note = `\n         ${near.line}  (copied from id ${near.id})`;
                } else {
                    note = '\n         no EVs: no other build of this Pokemon to copy from';
                }
            }
            b = {
                id: String(nextId++).padStart(2, '0'),
                pokemon: known ? known.pokemon : p.pokemon,
                build: p.text, synergy: [], format, isMeta: meta
            };
            builds.push(b);
            index.set(k, b);
            count.added++;
            console.log(`ADDED    ${b.pokemon} (id ${b.id})${known ? '' : '  <- new species name, check spelling'}${note}`);
        } else if (p.evs && parseBuild(b.build.split('\n')).evs !== p.evs) {   // no EVs pasted = keep old
            b.build = p.text;   // same id, synergy and isMeta
            count.updated++;
            console.log(`UPDATED  ${b.pokemon} (id ${b.id}) with the new EV spread`);
        } else {
            count.same++;
            console.log(`EXISTS   ${b.pokemon} (id ${b.id})`);
        }
        teamIds.push(b.id);
    }

    if (count.added || count.updated) save(BUILDS, JSON.stringify(builds, null, 4));
    console.log(`\n${count.added} added, ${count.updated} updated, ${count.same} already there, ${count.bad} skipped.`);

    const isTeam = teamIds.length >= 2 && teamIds.length <= 6 && !count.bad;
    // Same six builds in any order = same team
    const signature = ids => [...ids].sort().join(',');
    const twins = isTeam
        ? Object.keys(teams[format] || {}).filter(n => signature(teamEntry(teams[format][n]).pool) === signature(teamIds))
        : [];
    if (twins.length) console.log(`\nWARNING: this team already exists as "${twins.join('", "')}".`);

    if (isTeam && await yes(twins.length ? 'Save it again under another name?' : '\nSave this as a team?')) {
        const list = teams[format] || (teams[format] = {});
        let name = '';
        while (!name) {
            name = await ask('Team name (or SKIP): ');
            if (name.toUpperCase() === 'SKIP') break;
            if (name && Object.hasOwn(list, name) && !await yes(`"${name}" already exists. Overwrite?`)) name = '';
        }
        if (name.toUpperCase() !== 'SKIP') {
            list[name] = teamIds;
            save(TEAMS, teamsText(teams));
            console.log(`Saved team "${name}" under ${format}.`);
        }
    }
    rl.close();
}

main().catch(e => { console.error('Error:', e.message); process.exitCode = 1; });
