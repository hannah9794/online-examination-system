// Temporary home page: reports whether the app can reach Firestore.
// Replaced by the login page in Phase 5.
import { db, IS_CONFIGURED, USE_EMULATORS } from '../core/firebase.js';
import { doc, getDocFromServer } from '../core/sdk/firestore.js';

const statusEl = document.getElementById('connection-status');

const TONES = { success: 'alert--success', warning: 'alert--warning', error: 'alert--error' };

function show(state, text) {
  statusEl.dataset.state = state;
  statusEl.className = `alert ${TONES[state] ?? 'alert--info'}`;
  statusEl.replaceChildren(Object.assign(document.createElement('div'), { className: 'alert__body', textContent: text }));
}

async function checkConnection() {
  if (!IS_CONFIGURED) {
    show('warning', 'Firebase is not configured yet. Add the project settings to js/config/firebase-config.js.');
    return;
  }
  const target = USE_EMULATORS ? 'the local Firestore emulator' : 'Cloud Firestore';
  try {
    // A server round trip to the one document visitors may read (the school's public details).
    const snap = await getDocFromServer(doc(db, 'settings', 'school'));
    const school = snap.exists() ? ` School: ${snap.data().name}.` : ' School details have not been set up yet.';
    show('success', `Connected to ${target}.${school}`);
  } catch (err) {
    show('error', `Could not reach ${target} (${err?.code || 'unknown error'}).`);
  }
}

checkConnection();
