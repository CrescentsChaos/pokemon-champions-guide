'use strict';
const { initializeApp, getApps } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const config = require('../../js/ranked/config.js');
const { createReferee } = require('./referee.js');
const { createService } = require('./service.js');
const { createAdminStore } = require('./store-admin.js');
const { loadEngine } = require('./load-engine.js');

/** Builds the service on a firebase-admin app. Set FIREBASE_DATABASE_URL (and GOOGLE_APPLICATION_CREDENTIALS outside Google). */
function boot(options) {
    if (!getApps().length) initializeApp(options || (process.env.FIREBASE_DATABASE_URL ? { databaseURL: process.env.FIREBASE_DATABASE_URL } : undefined));
    const db = getDatabase();
    const referee = createReferee(Object.assign({ config }, loadEngine()));
    const service = createService({ store: createAdminStore(db), referee, config, log: (m) => console.log(m) });
    return { db, service, config };
}
module.exports = { boot };