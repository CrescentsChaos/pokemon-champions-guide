/**
 * Firebase settings for accounts, online play and the shared ladder.
 *
 * Leave this as `null` and the whole site keeps working exactly as before (no sign-in button works, no network calls are made);
 * the vs-AI ranked ladder then runs on this device only.
 *
 * To switch accounts and online play on, create a free Firebase project and paste its web-app config here.
 * Step by step: docs/online-setup.md.  These values are NOT secrets: access is controlled by database.rules.json.
 */
window.PCG_FIREBASE = {
  apiKey: "AIzaSyBaEpiRln4TAa5m0NOhRMWzccfjiC1O4Sw",
  authDomain: "pokemonchampionsguide-df4c3.firebaseapp.com",
  databaseURL: "https://pokemonchampionsguide-df4c3-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "pokemonchampionsguide-df4c3",
  storageBucket: "pokemonchampionsguide-df4c3.firebasestorage.app",
  messagingSenderId: "611872904014",
  appId: "1:611872904014:web:d837f787aedd0b815fc41f",
  measurementId: "G-XCMMFBHE60"
};