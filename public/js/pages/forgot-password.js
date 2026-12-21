// Forgot password: sends a reset link by email. The reply is the same whether or not the
// address has an account, so the page cannot be used to discover who is registered.
import { h } from '../core/dom.js';
import { auth, IS_CONFIGURED } from '../core/firebase.js';
import { sendPasswordResetEmail } from '../core/sdk/auth.js';
import { required } from '../core/validate.js';
import { mapAuthError, isUsernameAccount, usernameToEmail } from '../core/session.js';
import { field, createForm } from '../components/form.js';
import { alertBox } from '../components/states.js';
import { showSchoolName, setPage, notConfigured, linkRow, messageArea } from '../auth/public-page.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function main() {
  if (!IS_CONFIGURED) { notConfigured('Reset your password'); return; }
  showSchoolName();
  const message = messageArea();
  const mail = field({
    name: 'email', label: 'Email address or username', required: true, autocomplete: 'username',
    validators: [required('Email address or username')], attrs: { autocapitalize: 'none', spellcheck: 'false' },
  });

  const { form, submit } = createForm({
    fields: [mail],
    submitLabel: 'Send reset link',
    onSubmit: async ({ email }) => {
      message.clear();
      const address = usernameToEmail(email);
      if (isUsernameAccount(address)) {
        message.show('info', 'School usernames do not have an email address. Ask your teacher or the school administrator to reset your password.', 'Pupil accounts');
        return;
      }
      if (!EMAIL_RE.test(address)) { mail.setError('Enter a valid email address, like name@example.com.'); mail.input.focus(); return; }
      try {
        await sendPasswordResetEmail(auth, address);
      } catch (err) {
        // Do not reveal whether the account exists.
        if (!['auth/user-not-found', 'auth/invalid-email'].includes(err?.code)) {
          message.show('error', mapAuthError(err));
          return;
        }
      }
      sent(address);
    },
  });
  submit.classList.add('btn--block');

  setPage(
    h('h1', {}, 'Reset your password'),
    h('p', { class: 'text-muted' }, 'Enter the email address you use to sign in. We will send you a link to choose a new password.'),
    message.el,
    form,
    linkRow(['/', 'Back to sign in']),
  );
}

function sent(address) {
  const page = setPage(
    h('h1', { tabindex: '-1' }, 'Check your email'),
    alertBox({ type: 'success', message: `If an account exists for ${address}, we have sent a link to reset its password. The link expires after one hour.` }),
    h('p', { class: 'text-sm text-muted' }, 'No email? Check your spam folder, or try again in a few minutes.'),
    h('a', { class: 'btn btn--primary btn--block', href: '/' }, 'Back to sign in'),
  );
  page.querySelector('h1').focus();
}

main();
