/**
 * Achievements, collectible titles, trainer-card frames, profile decorations, seasonal rewards. Pure logic, UMD (window.PCGAchievements).
 * Every achievement is computed from real data: the lifetime summary (js/profile/analysis.js), the verified ladder rows, trophies and the friend count.
 * Nothing is stored as "unlocked": it is derived, so it can be checked again when someone else views a profile (a title that is not earned is not shown).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PCGAchievements = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const TIER_MIN = { Bronze: 1000, Silver: 1150, Gold: 1300, Platinum: 1450, Diamond: 1600, Master: 1800, Champion: 2000 };
    const sum = (o, f) => Object.keys(o || {}).reduce((n, k) => n + f(o[k]), 0);
    const maxOf = (o, f) => Object.keys(o || {}).reduce((n, k) => Math.max(n, f(o[k])), 0);

    /** ctx: { summary, peak (best verified online rating, 0 if none), pvp (ladder row or null), trophies: [{place,of,name,ts}], friends: number, seasonsFinished? } */
    function metrics(ctx) {
        const s = ctx.summary || {}; const mon = s.mon || {}; const modes = s.modes || {};
        const played = (k) => (modes[k] ? modes[k].n : 0);
        const trophies = ctx.trophies || [];
        return {
            rankReached: (Number.isFinite(ctx.bestRank) ? ctx.bestRank : -1) + 1,
            battles: s.n || 0, wins: s.w || 0, streak: s.best || 0, peak: ctx.peak || 0,
            higherWins: s.hi ? s.hi.w : 0, comebacks: s.cb || 0,
            ranked: played('ranked'), casual: played('casual'), privateMatches: played('private'), aiRanked: played('ai-ranked'), practice: played('practice'),
            species: Object.keys(mon).length, monUses: maxOf(mon, (m) => m.u), monWins: maxOf(mon, (m) => m.w), monKos: maxOf(mon, (m) => m.k), kos: sum(mon, (m) => m.k),
            formats: Object.keys(s.fmts || {}).length, tournamentsPlayed: trophies.length + (ctx.tournamentsEntered || 0), tournamentWins: trophies.filter((t) => t.place === 1).length,
            podiums: trophies.filter((t) => t.place <= 3).length, friends: ctx.friends || 0, seasonsPlayed: Object.keys(s.seasons || {}).filter((k) => s.seasons[k].n > 0).length
        };
    }
    const A = [];
    function add(id, cat, name, desc, key, goal, reward) { A.push({ id, cat, name, desc, key, goal, reward: reward || null }); }
    // milestones
    [[1, 'First Battle', 'Finish your first battle.', null], [10, 'Getting Started', 'Finish 10 battles.', null], [50, 'Regular', 'Finish 50 battles.', { deco: 'spark' }], [100, 'Centurion', 'Finish 100 battles.', { title: 'Centurion' }],
        [500, 'Veteran', 'Finish 500 battles.', { title: 'Veteran', deco: 'laurel' }], [1000, 'Lifer', 'Finish 1000 battles.', { title: 'Lifer' }]].forEach((x) => add('battles-' + x[0], 'Milestones', x[1], x[2], 'battles', x[0], x[3]));
    [[1, 'First Win', 'Win a battle.', null], [10, 'Ten Wins', 'Win 10 battles.', null], [50, 'Fifty Wins', 'Win 50 battles.', { title: 'Contender' }], [100, 'Hundred Wins', 'Win 100 battles.', { title: 'Winner', deco: 'star' }], [250, 'Dominant', 'Win 250 battles.', { title: 'Dominant' }]].forEach((x) => add('wins-' + x[0], 'Milestones', x[1], x[2], 'wins', x[0], x[3]));
    // streaks
    [[3, 'Hot Streak', 'Win 3 battles in a row.', null], [5, 'On Fire', 'Win 5 battles in a row.', { deco: 'flame' }], [10, 'Unstoppable', 'Win 10 battles in a row.', { title: 'Unstoppable' }], [20, 'Untouchable', 'Win 20 battles in a row.', { title: 'Untouchable', frame: 'blaze' }]].forEach((x) => add('streak-' + x[0], 'Win streaks', x[1], x[2], 'streak', x[0], x[3]));
    // rating thresholds (by best verified online rating)
    Object.keys(TIER_MIN).forEach((t) => add('rating-' + t.toLowerCase(), 'Rating', 'Reach ' + t, 'Reach ' + TIER_MIN[t] + ' rating on the online ladder.', 'peak', TIER_MIN[t], { title: t + ' Trainer', frame: t.toLowerCase() }));
    // ranked season ladder: highest rank ever reached (awarded by the server)
    [['ace', 'Ace Trainer'], ['veteran', 'Veteran'], ['gym', 'Gym Leader'], ['frontier', 'Frontier Brain'], ['elite', 'Elite Four'], ['champion', 'Champion'], ['legend', 'Legend']]
        .forEach((x, i) => add('rank-any-' + x[0], 'Ranked', x[1] + ' rank', 'Reach ' + x[1] + ' in any ranked format.', 'rankReached', i + 2,
            i >= 4 ? { title: 'Ranked ' + x[1], frame: 'rank-' + x[0] } : null));
    // beating stronger players
    [[1, 'Giant Slayer', 'Beat an opponent rated 50+ above you in ranked.', null], [5, 'Underdog', 'Beat higher-rated opponents 5 times.', { deco: 'bolt' }], [25, 'Upset Artist', 'Beat higher-rated opponents 25 times.', { title: 'Upset Artist' }]].forEach((x) => add('higher-' + x[0], 'Higher-rated opponents', x[1], x[2], 'higherWins', x[0], x[3]));
    [[1, 'Never Give Up', 'Win a battle after being two Pokémon behind.', null], [5, 'Comeback Kid', 'Win 5 battles after being two Pokémon behind.', { title: 'Comeback Kid' }]].forEach((x) => add('comeback-' + x[0], 'Comebacks', x[1], x[2], 'comebacks', x[0], x[3]));
    // specialization
    add('mon-uses-25', 'Specialization', 'Signature Pokémon', 'Bring the same Pokémon to 25 battles.', 'monUses', 25, { deco: 'ball' });
    add('mon-wins-25', 'Specialization', 'Specialist', 'Win 25 battles with the same Pokémon on your team.', 'monWins', 25, { title: 'Specialist' });
    add('mon-kos-50', 'Specialization', 'Knockout Artist', 'Score 50 knockouts with one Pokémon.', 'monKos', 50, { title: 'Knockout Artist' });
    add('species-20', 'Specialization', 'Wide Roster', 'Bring 20 different Pokémon into battle.', 'species', 20, { deco: 'dex' });
    add('kos-100', 'Specialization', 'Hundred KOs', 'Score 100 knockouts in total.', 'kos', 100, null);
    // participation
    add('ranked-10', 'Participation', 'Ladder Climber', 'Finish 10 ranked online battles.', 'ranked', 10, { deco: 'ladder' });
    add('ranked-100', 'Participation', 'Ladder Grinder', 'Finish 100 ranked online battles.', 'ranked', 100, { title: 'Grinder' });
    add('casual-10', 'Participation', 'Casual Player', 'Finish 10 casual online battles.', 'casual', 10, null);
    add('private-5', 'Participation', 'Friendly Rival', 'Finish 5 private room battles.', 'privateMatches', 5, null);
    add('ai-10', 'Participation', 'Sparring Partner', 'Finish 10 ranked battles against the AI.', 'aiRanked', 10, null);
    add('seasons-3', 'Participation', 'Season Regular', 'Play ranked battles in 3 different seasons.', 'seasonsPlayed', 3, { frame: 'season' });
    // tournaments
    add('tour-1', 'Tournaments', 'Entrant', 'Finish a tournament.', 'tournamentsPlayed', 1, null);
    add('tour-win-1', 'Tournaments', 'Tournament Champion', 'Win a tournament.', 'tournamentWins', 1, { title: 'Tournament Champion', frame: 'trophy' });
    add('tour-win-3', 'Tournaments', 'Dynasty', 'Win 3 tournaments.', 'tournamentWins', 3, { title: 'Dynasty' });
    add('tour-podium-3', 'Tournaments', 'Podium Regular', 'Finish in the top 3 of 3 tournaments.', 'podiums', 3, { deco: 'medal' });
    // social
    add('friends-1', 'Social', 'First Friend', 'Add your first friend.', 'friends', 1, null);
    add('friends-10', 'Social', 'Popular', 'Have 10 friends.', 'friends', 10, { deco: 'heart' });

    const TITLES = { Trainer: { name: 'Trainer', free: true } };
    const FRAMES = { plain: { name: 'Plain', free: true }, bronze: { name: 'Bronze' }, silver: { name: 'Silver' }, gold: { name: 'Gold' }, platinum: { name: 'Platinum' }, diamond: { name: 'Diamond' }, master: { name: 'Master' }, champion: { name: 'Champion' }, blaze: { name: 'Blaze' }, season: { name: 'Season' }, trophy: { name: 'Trophy' }, 'rank-elite': { name: 'Elite Four' }, 'rank-champion': { name: 'Champion (ranked)' }, 'rank-legend': { name: 'Legend' } };
    const DECOS = { none: { name: 'None', free: true }, spark: { name: 'Spark' }, laurel: { name: 'Laurel' }, star: { name: 'Star' }, flame: { name: 'Flame' }, bolt: { name: 'Bolt' }, ball: { name: 'Poké Ball' }, dex: { name: 'Dex' }, ladder: { name: 'Ladder' }, medal: { name: 'Medal' }, heart: { name: 'Heart' } };
    A.forEach((a) => { if (a.reward) { if (a.reward.title) TITLES[a.reward.title] = { name: a.reward.title, by: a.id }; if (a.reward.frame && FRAMES[a.reward.frame]) FRAMES[a.reward.frame].by = a.id; if (a.reward.deco && DECOS[a.reward.deco]) DECOS[a.reward.deco].by = a.id; } });
    const BANNERS = { dusk: 'Dusk', ember: 'Ember', ocean: 'Ocean', forest: 'Forest', violet: 'Violet', steel: 'Steel' };
    const THEMES = { default: 'Site default', crimson: 'Crimson', azure: 'Azure', emerald: 'Emerald', amethyst: 'Amethyst', gold: 'Gold' };

    function evaluate(ctx) {
        const m = metrics(ctx);
        return A.map((a) => { const have = m[a.key] || 0; return { id: a.id, cat: a.cat, name: a.name, desc: a.desc, goal: a.goal, progress: Math.min(have, a.goal), have, done: have >= a.goal, reward: a.reward }; });
    }
    function unlocked(ctx) {
        const list = evaluate(ctx); const done = new Set(list.filter((a) => a.done).map((a) => a.id));
        const pick = (cat) => Object.keys(cat).filter((k) => cat[k].free || done.has(cat[k].by));
        return { achievements: done, titles: new Set(pick(TITLES)), frames: new Set(pick(FRAMES)), decos: new Set(pick(DECOS)), list };
    }
    /** Seasonal rewards: one per finished season with enough games, by the highest rating reached in it. */
    function seasonRewards(summary, currentSid, minGames, tierOf) {
        minGames = minGames || 5; const out = [];
        Object.keys((summary && summary.seasons) || {}).sort().forEach((sid) => {
            const s = summary.seasons[sid]; if (sid >= currentSid || s.n < minGames) return;
            out.push({ season: sid, games: s.n, wins: s.w, peak: s.hi, tier: tierOf ? tierOf(s.hi).name : null });
        });
        return out;
    }
    /** Is this cosmetic earned? Used when drawing someone else's card so a chosen title cannot be faked. */
    function entitled(ctx, kind, id) {
        const u = unlocked(ctx); const set = { title: u.titles, frame: u.frames, deco: u.decos }[kind]; return !!set && set.has(id);
    }
    return { evaluate, unlocked, seasonRewards, entitled, metrics, TITLES, FRAMES, DECOS, BANNERS, THEMES, TIER_MIN, ALL: A };
});
