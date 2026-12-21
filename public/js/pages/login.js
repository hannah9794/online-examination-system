// Sign-in page (/). Accepts a school-issued username (students) or an email address.
import { h } from '../core/dom.js';
import { IS_CONFIGURED } from '../core/firebase.js';
import { required } from '../core/validate.js';
import {
  signIn, currentUser, loadProfile, destinationAfterLogin, mapAuthError,
} from '../core/session.js';
import { field, createForm } from '../components/form.js';
import { showSchoolName, setPage, notConfigured, linkRow, messageArea } from '../auth/public-page.js';

const params = new URLSearchParams(location.search);
const next = params.get('next');

const NOTICES = {
  'signed-out': ['success', 'You have signed out.'],
  idle: ['info', 'You were signed out after 30 minutes without activity. Please sign in again.'],
  'password-reset': ['success', 'Your password has been changed. Sign in with your new password.'],
};

async function main() {
  if (!IS_CONFIGURED) { notConfigured('Sign in'); return; }
  showSchoolName();

  // Already signed in (and not just signed out)? Go straight to the right place.
  const user = await currentUser();
  if (user) {
    try {
      const profile = await loadProfile(user.uid);
      location.replace(destinationAfterLogin(profile, next));
      return;
    } catch { /* fall through to the form */ }
  }

  const message = messageArea();
  const notice = NOTICES[params.get('reason')];
  if (notice) message.show(...notice);
  else if (next) message.show('info', 'Please sign in to continue.');

  const identifier = field({
    name: 'identifier', label: 'Username or email', required: true, autocomplete: 'username',
    hint: 'Pupils: use the username from your school, for example BS-2026-0001.',
    validators: [required('Username or email')], attrs: { autocapitalize: 'none', spellcheck: 'false' },
  });
  const password = field({
    name: 'password', label: 'Password', type: 'password', required: true, autocomplete: 'current-password',
    validators: [required('Password')],
  });
  const remember = field({
    name: 'remember', label: 'Keep me signed in on this device', type: 'checkbox',
    hint: 'Only on your own device. On shared school computers, leave this unticked.',
  });

  const { form, submit } = createForm({
    fields: [identifier, password, remember],
    submitLabel: 'Sign in',
    onSubmit: async (values) => {
      message.clear();
      try {
        const { profile } = await signIn(values.identifier, values.password, { remember: values.remember });
        location.replace(destinationAfterLogin(profile, next));
      } catch (err) {
        password.value = '';
        message.show('error', mapAuthError(err));
        password.input.focus();
      }
    },
  });
  submit.classList.add('btn--block');

  setPage(
    h('h1', {}, 'Sign in'),
    message.el,
    form,
    linkRow(['/forgot-password.html', 'Forgot your password?'], ['/register.html', 'Request an account']),
  );
}

main();
