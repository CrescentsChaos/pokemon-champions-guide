'use strict';
/**
 * Alternative host without Cloud Functions: run this on any always-on machine.
 *   npm i --no-save firebase-admin
 *   GOOGLE_APPLICATION_CREDENTIALS=key.json FIREBASE_DATABASE_URL=https://...  node server/worker.js
 * Run ONE worker (or Cloud Functions), not both. The key file is a secret: never commit it.
 */
const { boot } = require('./ranked/boot.js');
const { db, service, config } = boot();
const run = (p) => p.catch((e) => console.error(e));

db.ref('ranked/serverMatches').orderByChild('open').equalTo(true).on('child_added', (s) => {
    db.ref('matches/' + s.key + '/reports').on('child_added', () => run(service.processMatch(s.key)));
});
db.ref('ranked/serverMatches').on('child_removed', (s) => db.ref('matches/' + s.key + '/reports').off());
Object.keys(config.formats).forEach((f) => {
    const go = () => run(service.matchmake(f));
    db.ref('ranked/queue/' + f).on('child_added', go);
    db.ref('ranked/queue/' + f).on('child_changed', go);
});
let busy = false;
setInterval(() => { if (busy) return; busy = true; run(service.maintenance()).then(() => { busy = false; }); }, 15000);
console.log('ranked worker running');
