/**
 * Turns a finished (or forfeited) battle into profile data. Browser only (window.PCGRecorder).
 *   PCGRecorder.record({ id, session, side, result, why, forfeit, startedAt, mode, fmt, opp, rating, teamName })
 * Visitors and guests are skipped silently; failures are kept in a small outbox and retried on the next visit.
 */
(function (root) {
    'use strict';
    var An = root.PCGAnalysis;
    function record(o) {
        var rt = root.PCGProfileRuntime; if (!rt || !An) return Promise.resolve(null);
        var replay = null; try { replay = o.session.exportReplay(); } catch (e) { replay = null; }
        var slots = replay && replay.teams ? replay.teams.map(function (t) { return t.slots; }) : [];
        var rec;
        try {
            rec = An.summarizeBattle(o.session.battle, o.side, {
                ts: Date.now(), mode: o.mode, fmt: o.fmt || 'champions-doubles', why: o.why || 'normal', result: o.result, forfeit: !!o.forfeit, durationSec: o.startedAt ? (Date.now() - o.startedAt) / 1000 : 0,
                opp: o.opp, rating: o.rating, team: { id: An.teamKey(slots[o.side]), sk: An.speciesKey(slots[o.side]), name: o.teamName || '' }, slots: slots
            });
        } catch (e) { console.warn('[profile] could not summarise battle', e); return Promise.resolve(null); }
        return rt.get().then(function (r) {
            if (!r) return null;
            return r.store.recordBattle(o.id, rec, replay).then(function (out) { announce(r, out); return out; }, function (e) { rt.queue(r.uid, o.id, rec, replay); console.warn('[profile] saved for later', e); return null; });
        });
    }
    function announce(r, out) {
        var UI = root.PCGAccountUI; if (!out || !out.fresh || !out.fresh.length || !UI || !UI.toast) return;
        r.store.loadSettings().then(function (st) { if (st.notif.achievements) out.fresh.slice(0, 3).forEach(function (a) { UI.toast('Achievement unlocked: ' + a.name); }); }).catch(function () { /* optional */ });
    }
    root.PCGRecorder = { record: record };
})(window);
