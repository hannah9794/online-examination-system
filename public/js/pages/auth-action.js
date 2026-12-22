// Handles links from Firebase Authentication emails (set as the custom action URL in the
// Firebase console): password reset, email verification and email-change recovery.
import { h } from '../core/dom.js';
import { auth, IS_CONFIGURED } from '../core/firebase.js';
import {
  verifyPasswordResetCode, confirmPasswordReset, applyActionCode, checkActionCode,
} from '../core/sdk/auth.js';
import { required, password, matches } from '../core/validate.js';
import { mapAuthError } from '../core/session.js';
import { field, createForm } from '../components/form.js';
import { alertBox, loadingState } from '../components/states.js';
import { showSchoolName, setPage, notConfigured, messageArea } from '../auth/public-page.js';

const params = new URLSearchParams(location.search);
const mode = params.get('mode');
const code = params.get('oobCode');

// Remove the one-time code from the address bar and history.
history.replaceState(null, '', location.pathname);

function failure(title, err, retry = ['/forgot-password.html', 'Request a new link']) {
  setPage(
    h('h1', {}, title),
    alertBox({ type: 'error', message: mapAuthError(err) }),
    h('a', { class: 'btn btn--primary btn--block', href: retry[0] }, retry[1]),
    h('a', { class: 'btn btn--block', href: '/' }, 'Back to sign in'),
  );
}

async function resetPassword() {
  setPage(h('h1', {}, 'Choose a new password'), loadingState('Checking your link…'));
  let email;
  try { email = await verifyPasswordResetCode(auth, code); } catch (err) { failure('Link not valid', err); return; }

  const message = messageArea();
  const pass = field({ name: 'password', label: 'New password', type: 'password', required: true, autocomplete: 'new-password',
    hint: 'At least 8 characters, with letters and numbers.', validators: [required('New password'), password()] });
  const confirm = field({ name: 'confirm', label: 'Confirm new password', type: 'password', required: true, autocomplete: 'new-password',
    validators: [required('Confirm new password'), matches(() => pass.value, 'The passwords do not match.')] });
  // Hidden username field helps password managers save the right account.
  const username = h('input', { type: 'email', name: 'username', autocomplete: 'username', value: email, hidden: true, readonly: true });

  const { form, submit } = createForm({
    fields: [pass, confirm],
    submitLabel: 'Change password',
    onSubmit: async (values) => {
      message.clear();
      try {
        await confirmPasswordReset(auth, code, values.password);
        location.replace('/?reason=password-reset');
      } catch (err) {
        message.show('error', mapAuthError(err));
      }
    },
  });
  form.prepend(username);
  submit.classList.add('btn--block');
  setPage(h('h1', {}, 'Choose a new password'), h('p', { class: 'text-muted' }, 'For ', h('strong', {}, email)), message.el, form);
}

async function verifyEmail() {
  setPage(h('h1', {}, 'Verify your email'), loadingState('Verifying…'));
  try {
    await applyActionCode(auth, code);
    await auth.currentUser?.reload().catch(() => {});
  } catch (err) {
    failure('Link not valid', err, ['/pending.html', 'Go to account status']);
    return;
  }
  setPage(
    h('h1', {}, 'Email verified'),
    alertBox({ type: 'success', message: 'Thank you. Your email address has been confirmed.' }),
    h('a', { class: 'btn btn--primary btn--block', href: auth.currentUser ? '/pending.html' : '/' }, 'Continue'),
  );
}

async function recoverEmail() {
  setPage(h('h1', {}, 'Restore your email'), loadingState('Checking your link…'));
  try {
    const info = await checkActionCode(auth, code);
    await applyActionCode(auth, code);
    setPage(
      h('h1', {}, 'Email restored'),
      alertBox({ type: 'success', message: `Your sign-in email has been changed back to ${info.data.email}. If you did not ask for the change, reset your password now.` }),
      h('a', { class: 'btn btn--primary btn--block', href: '/forgot-password.html' }, 'Reset password'),
    );
  } catch (err) {
    failure('Link not valid', err);
  }
}

function main() {
  if (!IS_CONFIGURED) { notConfigured('Account action'); return; }
  showSchoolName();
  if (!code) { failure('Link not valid', { code: 'auth/invalid-action-code' }); return; }
  if (mode === 'resetPassword') resetPassword();
  else if (mode === 'verifyEmail') verifyEmail();
  else if (mode === 'recoverEmail') recoverEmail();
  else failure('Link not valid', { code: 'auth/invalid-action-code' });
}

main();
