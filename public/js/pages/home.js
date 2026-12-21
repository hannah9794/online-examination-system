// Temporary Phase 2 home page: reports whether the app can reach Firestore.
// Replaced by the login page in Phase 5.
import { db, IS_CONFIGURED, USE_EMULATORS } from '../core/firebase.js';
import { doc, getDocFromServer } from '../core/sdk/firestore.js';

const statusEl = document.getElementById('connection-status');

function show(state, text) {
  statusEl.dataset.state = state;
  statusEl.textContent = text;
}

async function checkConnection() {
  if (!IS_CONFIGURED) {
    show('warning', 'Firebase is not configured yet. Add the project settings to js/config/firebase-config.js.');
    return;
  }
  const target = USE_EMULATORS ? 'the local Firestore emulator' : 'Cloud Firestore';
  try {
    // A server round trip. Placeholder rules deny every read, so "permission-denied"
    // proves the request reached Firestore and was evaluated by the Security Rules.
    await getDocFromServer(doc(db, 'settings', 'school'));
    show('success', `Connected to ${target}.`);
  } catch (err) {
    if (err?.code === 'permission-denied') {
      show('success', `Connected to ${target}. Access is denied by the security rules, as expected at this stage.`);
    } else {
      show('error', `Could not reach ${target} (${err?.code || 'unknown error'}).`);
    }
  }
}

checkConnection();
