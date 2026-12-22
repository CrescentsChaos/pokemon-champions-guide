'use strict';
/** Cloud Functions host (Blaze plan). Built by `node server/build.js`, which copies the shared code into ./app. */
const { onValueCreated, onValueWritten } = require('firebase-functions/v2/database');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { boot } = require('./app/server/ranked/boot.js');

const REGION = 'asia-southeast1'; // must match the Realtime Database region
const OPTS = { region: REGION, memory: '512MiB', maxInstances: 10 };
let cached; const app = () => cached || (cached = boot());

exports.rankedReport = onValueCreated(Object.assign({ ref: '/matches/{mid}/reports/{uid}' }, OPTS), (e) => app().service.processMatch(e.params.mid));
exports.rankedQueue = onValueWritten(Object.assign({ ref: '/ranked/queue/{format}/{uid}' }, OPTS), (e) => (e.data.after.exists() ? app().service.matchmake(e.params.format) : null));
exports.rankedTick = onSchedule({ schedule: 'every 1 minutes', region: REGION, memory: '512MiB', timeoutSeconds: 300, maxInstances: 1 }, () => app().service.maintenance());
