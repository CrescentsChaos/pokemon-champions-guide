/**
 * Ranked ladder settings. Shared by the server (authoritative) and the browser (display only).
 * After changing anything here, redeploy the server (node server/build.js) and the site together.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PCGRankedConfig = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const DAY = 86400000;
    return {
        ranks: [
            { id: 'youngster', name: 'Youngster', min: 0, color: '#8fbf6a' },
            { id: 'ace', name: 'Ace Trainer', min: 800, color: '#4fa8e8' },
            { id: 'veteran', name: 'Veteran', min: 1000, color: '#c98a52' },
            { id: 'gym', name: 'Gym Leader', min: 1200, color: '#e0c341' },
            { id: 'frontier', name: 'Frontier Brain', min: 1400, color: '#3fd1b0' },
            { id: 'elite', name: 'Elite Four', min: 1600, color: '#9b7bff' },
            { id: 'champion', name: 'Champion', min: 1800, color: '#ff5c7a' },
            { id: 'legend', name: 'Legend', min: 2000, color: '#ffb02e' }
        ],
        // Each format has its own RP, statistics, queue and leaderboards. Ids are database keys: never rename one in use.
        formats: {
            vgc: { name: 'VGC Doubles', teamPreset: 'champions-doubles', rules: { format: 'doubles', bring: 4, leads: 2, tera: false, itemClause: true, speciesClause: true, allowNonChampions: false } },
            singles: { name: 'Singles', teamPreset: 'champions-doubles', rules: { format: 'singles', bring: 3, leads: 1, tera: false, itemClause: true, speciesClause: true, allowNonChampions: false } },
            open: { name: 'Anything Goes Doubles', teamPreset: 'anything-goes', rules: { format: 'doubles', bring: 4, leads: 2, tera: false, itemClause: false, speciesClause: false, allowNonChampions: true } }
        },
        rating: {
            startRp: 1000, floorRp: 0, scale: 400,
            baseK: 40,                 // an established player gains or loses about 20 RP against an equal
            uncertaintyBoost: 0.6,     // up to +60% K while the rating is uncertain
            rdStart: 350, rdMin: 60, rdPerWeekIdle: 35,
            minChange: 4, maxChange: 35
        },
        placement: { matches: 10, k: [120, 110, 100, 90, 80, 70, 65, 60, 55, 50], provisionalOpponentWeight: 0.8, capRp: 1599 },
        streak: [{ wins: 10, bonus: 8 }, { wins: 7, bonus: 6 }, { wins: 5, bonus: 4 }, { wins: 3, bonus: 2 }],
        season: { epoch: '2026-12-01', months: 3, resetAnchor: 1000, resetKeep: 0.5, resetCap: 1599, resetRd: 180, minGamesForReward: 10 },
        decay: { fromRp: 1600, floorRp: 1600, graceDays: 14, warnDays: 10, noticeDays: 3, perDay: 5 },
        abuse: {
            pairWindow: DAY,
            pairFactors: [1, 1, 1, 0.5, 0.5],   // 1st..5th rated game against the same player in the window; after that 0
            rematchCooldown: 10 * 60000,
            earlyForfeitTurns: 1, earlyForfeitFactor: 0.5,  // winner's gain when the loser gives up at once
            dodgeLimit: 3, dodgeWindow: 3600000, dodgeCooldown: 10 * 60000
        },
        match: {
            previewSeconds: 150, moveSeconds: 90, switchSeconds: 60, deadlineGrace: 30, teamWaitSeconds: 120,
            reconnectSeconds: 30, staleSeconds: 600, abandonSeconds: 1800, afkStreak: 3
        },
        queue: { windowStart: 100, windowStep: 50, windowEverySeconds: 10, windowMax: 600, heartbeatSeconds: 10, staleSeconds: 35 }
    };
});
