// Creates Firebase Auth logins for other people WITHOUT signing the administrator out.
// A second, temporary Firebase app instance (in-memory session) creates the account; the
// profile is then written by the admin's own session, where the Security Rules apply.
import { initializeApp, deleteApp } from '../core/sdk/app.js';
import {
  initializeAuth, inMemoryPersistence, connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, signOut,
} from '../core/sdk/auth.js';
import { app, USE_EMULATORS } from '../core/firebase.js';

let counter = 0;

/**
 * Create the Auth account, then run commit(uid) (the Firestore batch). If commit fails,
 * the new Auth account is deleted again so no orphan login remains.
 * @returns {Promise<string>} the new uid
 */
export async function createLogin(email, password, commit) {
  const second = initializeApp(app.options, `bsems-provision-${Date.now()}-${++counter}`);
  const auth2 = initializeAuth(second, { persistence: inMemoryPersistence });
  if (USE_EMULATORS) connectAuthEmulator(auth2, 'http://127.0.0.1:9099', { disableWarnings: true });
  try {
    const { user } = await createUserWithEmailAndPassword(auth2, email, password);
    try {
      await commit(user.uid);
    } catch (err) {
      await deleteUser(user).catch(() => {});
      throw err;
    }
    return user.uid;
  } finally {
    await signOut(auth2).catch(() => {});
    await deleteApp(second).catch(() => {});
  }
}
