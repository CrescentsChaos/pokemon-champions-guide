/**
 * Firebase settings for accounts, online play and the shared ladder.
 *
 * Leave this as `null` and the whole site keeps working exactly as before (no sign-in button works, no network calls are made);
 * the vs-AI ranked ladder then runs on this device only.
 *
 * To switch accounts and online play on, create a free Firebase project and paste its web-app config here.
 * Step by step: docs/online-setup.md.  These values are NOT secrets: access is controlled by database.rules.json.
 */
window.PCG_FIREBASE = null;
/*
window.PCG_FIREBASE = {
    apiKey: 'AIza...',
    authDomain: 'your-project.firebaseapp.com',
    databaseURL: 'https://your-project-default-rtdb.firebaseio.com',   // required (Realtime Database)
    projectId: 'your-project',
    appId: '1:1234567890:web:abcdef'
};
*/
