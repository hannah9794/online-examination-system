// Sign-in, sign-out, role routing and page guards.
//
// Security note: everything here improves the user experience only. Firestore Security
// Rules are the real enforcement — a user who bypasses these guards still cannot read or
// write anything their role and account status do not allow.
import { auth, db, IS_CONFIGURED } from './firebase.js';
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut, setPersistence,
  browserLocalPersistence, browserSessionPersistence,
} from './sdk/auth.js';
import {
  doc, getDoc, onSnapshot, updateDoc, serverTimestamp, terminate, clearIndexedDbPersistence, waitForPendingWrites,
} from './sdk/firestore.js';

export {
  STUDENT_EMAIL_DOMAIN, PORTAL_PATHS, usernameToEmail, isUsernameAccount, routeFor, sanitiseNext, destinationAfterLogin,
} from './auth-routing.js';
import { usernameToEmail, routeFor, PORTAL_PATHS } from './auth-routing.js';

export const IDLE_MINUTES = 30;

// A page restored by Back or Forward from the browser's back/forward cache would show what was on
// screen before, without running the page guards again (for example after signing out).
// Reload it instead, so every visit is checked afresh.
addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
const ACTIVITY_KEY = 'bsems:lastActivity';
let signingOut = false;

/** Friendly, non-revealing messages for Firebase Auth error codes. */
export function mapAuthError(err) {
  const code = err?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'The username, email or password is incorrect.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes and try again, or reset your password.';
    case 'auth/network-request-failed':
    case 'unavailable':
      return 'Could not connect. Check your internet connection and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact the school administrator.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Sign in, or reset your password if you have forgotten it.';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'Choose a stronger password: at least 8 characters with letters and numbers.';
    case 'auth/requires-recent-login':
      return 'For your security, sign in again before making this change.';
    case 'auth/expired-action-code':
      return 'This link has expired. Request a new one.';
    case 'auth/invalid-action-code':
      return 'This link is invalid or has already been used. Request a new one.';
    case 'bsems/registration-closed':
      return 'Account requests are closed at the moment. Contact the school administrator.';
    case 'bsems/not-configured':
      return 'The system is not configured yet. Contact the school administrator.';
    default:
      return 'Something went wrong. Please try again.';
  }
}

function authError(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

/** Resolves with the current Firebase user (or null) once Auth has restored its state. */
export function currentUser() {
  if (!auth) return Promise.resolve(null);
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => { stop(); resolve(user); });
  });
}

/** Read users/{uid}. Returns null when the profile does not exist. */
export async function loadProfile(uid) {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/**
 * Sign in with a username or email. By default the session ends when the browser is
 * closed (safer on shared school computers); "keep me signed in" keeps it on this device.
 * @returns {{ user, profile }}
 */
export async function signIn(identifier, password, { remember = false } = {}) {
  if (!auth) throw authError('bsems/not-configured');
  await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
  const { user } = await signInWithEmailAndPassword(auth, usernameToEmail(identifier), password);
  const profile = await loadProfile(user.uid);
  if (profile?.status === 'active') {
    // Best effort; the rules only accept the server time for this field.
    updateDoc(doc(db, 'users', user.uid), { lastLoginAt: serverTimestamp(), updatedAt: serverTimestamp() }).catch(() => {});
  }
  markActivity();
  return { user, profile };
}

/**
 * Secure sign-out: waits briefly for queued writes (e.g. a last autosave), signs out,
 * clears this tab's session data and the local Firestore cache, and replaces the history
 * entry so Back does not return to a protected page.
 */
export async function signOutUser({ reason = 'signed-out' } = {}) {
  if (signingOut) return;
  signingOut = true;
  try {
    if (db) await Promise.race([waitForPendingWrites(db), new Promise((r) => setTimeout(r, 3000))]);
  } catch { /* offline: nothing more we can do */ }
  try { if (auth) await signOut(auth); } catch { /* already signed out */ }
  try { sessionStorage.clear(); } catch { /* storage unavailable */ }
  try { localStorage.removeItem(ACTIVITY_KEY); } catch { /* storage unavailable */ }
  try {
    if (db) {
      await terminate(db);
      // Fails harmlessly while another BSEMS tab is still open.
      await clearIndexedDbPersistence(db);
    }
  } catch { /* another tab holds the cache */ }
  location.replace(`/?reason=${encodeURIComponent(reason)}`);
}

function go(path) {
  location.replace(path);
  return new Promise(() => {}); // never resolves: the page is unloading
}

/**
 * Guard for pages that need a signed-in user.
 * @param {{ role?: 'admin'|'teacher'|'student', allow?: (profile) => boolean,
 *           onChange?: (profile) => void }} opts
 *   role  — portal pages: the active role required. Wrong role → own portal; not active → pending page.
 *   allow — other pages (pending, change password): custom check; returning false redirects to routeFor().
 * Keeps listening to users/{uid}: a suspension, rejection or role change takes effect immediately.
 * @returns {Promise<{ user, profile }>}
 */
export async function requireUser({ role = null, allow = null, onChange = null } = {}) {
  if (!IS_CONFIGURED) return go('/');
  const user = await currentUser();
  if (!user) {
    const next = location.pathname + location.search + location.hash;
    return go(`/?next=${encodeURIComponent(next)}`);
  }

  const permitted = (profile) => (role
    ? routeFor(profile) === PORTAL_PATHS[role]
    : (allow ? allow(profile) : true));

  // Signed out in another tab (shared persistence) → back to sign-in.
  onAuthStateChanged(auth, (u) => { if (!u && !signingOut) location.replace('/'); });

  return new Promise((resolve, reject) => {
    let ready = false;
    onSnapshot(doc(db, 'users', user.uid), { includeMetadataChanges: true }, (snap) => {
      // Decide only on server-confirmed data: a local write the rules may still reject
      // (latency compensation) must not move the user around.
      if (snap.metadata.hasPendingWrites || signingOut) return;
      const profile = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      if (!permitted(profile)) {
        location.replace(routeFor(profile));
        return;
      }
      if (!ready) {
        ready = true;
        resolve({ user, profile });
      } else {
        onChange?.(profile);
      }
    }, (err) => {
      if (!ready) reject(err);
    });
  });
}

// ------------------------------------------------------------------ inactivity sign-out

/** Record activity (shared across tabs through localStorage). */
export function markActivity() {
  try { localStorage.setItem(ACTIVITY_KEY, String(Date.now())); } catch { /* storage unavailable */ }
}

function lastActivity() {
  try { return Number(localStorage.getItem(ACTIVITY_KEY)) || Date.now(); } catch { return Date.now(); }
}

/**
 * Sign out after `minutes` without interaction in any BSEMS tab.
 * isPaused() → true suspends the timer (used while an exam is in progress).
 * @returns {() => void} stop function
 */
export function startIdleTimer({ minutes = IDLE_MINUTES, isPaused = () => false } = {}) {
  let last = 0;
  const onActivity = () => {
    const now = Date.now();
    if (now - last > 15_000) { last = now; markActivity(); } // throttle writes
  };
  const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
  events.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
  markActivity();
  const timer = setInterval(() => {
    if (isPaused()) { markActivity(); return; }
    if (Date.now() - lastActivity() > minutes * 60_000) {
      clearInterval(timer);
      signOutUser({ reason: 'idle' });
    }
  }, 30_000);
  return () => {
    clearInterval(timer);
    events.forEach((e) => window.removeEventListener(e, onActivity));
  };
}
