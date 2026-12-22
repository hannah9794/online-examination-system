// Single place where Firebase is initialised. Every other module imports from here.
import { initializeApp } from './sdk/app.js';
import {
  initializeAuth, connectAuthEmulator, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence,
} from './sdk/auth.js';
import {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager,
} from './sdk/firestore.js';
import { firebaseConfig, EMULATOR_PROJECT_ID } from '../config/firebase-config.js';

/** Running on this machine → use the local emulators, never the real project. */
export const USE_EMULATORS = ['localhost', '127.0.0.1'].includes(location.hostname);

/** False when the real config has not been filled in yet (only relevant off localhost). */
export const IS_CONFIGURED =
  USE_EMULATORS || !Object.values(firebaseConfig).some((v) => String(v).includes('REPLACE_ME'));

const config = USE_EMULATORS
  ? { apiKey: 'demo-api-key', authDomain: `${EMULATOR_PROJECT_ID}.firebaseapp.com`, projectId: EMULATOR_PROJECT_ID, appId: 'demo-bsems-web' }
  : firebaseConfig;

export const app = IS_CONFIGURED ? initializeApp(config) : null;

// initializeAuth rather than getAuth: getAuth also loads Google's pop-up sign-in helper from
// apis.google.com, which BSEMS never uses (email and password only) and the CSP rightly blocks.
export const auth = app
  ? initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] })
  : null;

// Persistent cache: keeps data and queued writes in IndexedDB, so exams survive
// short connection drops and page reloads. Shared safely across tabs.
export const db = app
  ? initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    })
  : null;

if (USE_EMULATORS && app) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}
