// Account request page. Creates a PENDING account; an administrator approves it and sets the role.
// The Security Rules refuse any attempt to create a profile with a role or an active status.
import { h, icon } from '../core/dom.js';
import { IS_CONFIGURED } from '../core/firebase.js';
import { required, email, minLength, maxLength, password, matches, phone } from '../core/validate.js';
import { mapAuthError, currentUser, loadProfile, routeFor } from '../core/session.js';
import { registerAccount } from '../services/users.js';
import { field, createForm } from '../components/form.js';
import { alertBox } from '../components/states.js';
import { showSchoolName, setPage, notConfigured, linkRow, messageArea } from '../auth/public-page.js';

async function main() {
  if (!IS_CONFIGURED) { notConfigured('Request an account'); return; }
  showSchoolName();

  const user = await currentUser();
  if (user) {
    const profile = await loadProfile(user.uid).catch(() => null);
    if (profile) { location.replace(routeFor(profile)); return; }
  }

  const message = messageArea();
  const name = field({ name: 'displayName', label: 'Full name', required: true, autocomplete: 'name',
    validators: [required('Full name'), minLength(2, 'Full name'), maxLength(80, 'Full name')] });
  const mail = field({ name: 'email', label: 'Email address', type: 'email', required: true, autocomplete: 'email',
    validators: [required('Email address'), email()] });
  const role = field({ name: 'requestedRole', label: 'I am a', type: 'select', required: true, placeholder: 'Select…',
    options: [{ value: 'teacher', label: 'Teacher' }, { value: 'student', label: 'Student (with my own or a guardian’s email)' }],
    hint: 'Younger pupils do not need to register: the school gives them a username.',
    validators: [required('Account type')] });
  const tel = field({ name: 'phone', label: 'Phone number', type: 'tel', autocomplete: 'tel', optionalText: true,
    validators: [phone()] });
  const pass = field({ name: 'password', label: 'Password', type: 'password', required: true, autocomplete: 'new-password',
    hint: 'At least 8 characters, with letters and numbers.', validators: [required('Password'), password()] });
  const confirm = field({ name: 'confirm', label: 'Confirm password', type: 'password', required: true, autocomplete: 'new-password',
    validators: [required('Confirm password'), matches(() => pass.value, 'The passwords do not match.')] });

  const { form, submit } = createForm({
    fields: [name, mail, role, tel, pass, confirm],
    submitLabel: 'Request account',
    onSubmit: async (values) => {
      message.clear();
      try {
        const { user: created, verificationSent } = await registerAccount(values);
        confirmation(created.email, verificationSent);
      } catch (err) {
        message.show('error', mapAuthError(err));
        message.el.scrollIntoView({ block: 'nearest' });
      }
    },
  });
  submit.classList.add('btn--block');

  setPage(
    h('h1', {}, 'Request an account'),
    h('p', { class: 'text-muted' }, 'An administrator will check your request before you can use BSEMS.'),
    message.el,
    form,
    linkRow(['/', 'I already have an account']),
  );
}

function confirmation(address, verificationSent) {
  const page = setPage(
    h('h1', { tabindex: '-1' }, 'Request received'),
    alertBox({ type: 'success', title: 'Your account request has been sent.', message: 'An administrator will review it. You can sign in at any time to check its status.' }),
    verificationSent
      ? h('p', {}, icon('info', { size: 'sm' }), ' We sent a verification link to ', h('strong', {}, address), '. Open it to confirm your email address.')
      : h('p', {}, 'We could not send the verification email just now. You can resend it from the status page.'),
    h('a', { class: 'btn btn--primary btn--block', href: '/pending.html' }, 'View account status'),
  );
  page.querySelector('h1').focus();
}

main();
