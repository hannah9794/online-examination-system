// Account status page for signed-in users who cannot use a portal yet:
// pending approval, suspended, request declined, login disabled, or profile missing.
// It listens to the profile live, so approval moves the user on without reloading.
import { h, icon } from '../core/dom.js';
import { auth } from '../core/firebase.js';
import { sendEmailVerification } from '../core/sdk/auth.js';
import { requireUser, routeFor, signOutUser, isUsernameAccount, mapAuthError } from '../core/session.js';
import { formatDateTime, ROLE_LABELS } from '../core/format.js';
import { alertBox } from '../components/states.js';
import { showSchoolName, setPage, messageArea } from '../auth/public-page.js';

const STATES = {
  pending: {
    title: 'Your account is awaiting approval', type: 'info',
    text: 'An administrator will review your request. This page updates by itself when your account is approved.',
  },
  suspended: {
    title: 'Your account is suspended', type: 'warning',
    text: 'You cannot use BSEMS while your account is suspended. Contact the school administrator.',
  },
  rejected: {
    title: 'Your account request was not approved', type: 'error',
    text: 'Contact the school administrator if you think this is a mistake.',
  },
  disabled: {
    title: 'This login is no longer active', type: 'error',
    text: 'The school has replaced or closed this login. Ask your teacher or the administrator for your current login details.',
  },
  missing: {
    title: 'Your account setup is incomplete', type: 'warning',
    text: 'We could not find your account details. Sign out and request an account again, or contact the school administrator.',
  },
};

function view(user, profile) {
  const state = STATES[profile?.status] ?? STATES.missing;
  const message = messageArea();
  const details = profile ? h('dl', { class: 'details-list' },
    h('div', {}, h('dt', { class: 'text-muted' }, 'Name'), h('dd', {}, profile.displayName)),
    h('div', {}, h('dt', { class: 'text-muted' }, 'Sign-in'), h('dd', {}, user.email)),
    profile.requestedRole && h('div', {}, h('dt', { class: 'text-muted' }, 'Requested access'), h('dd', {}, ROLE_LABELS[profile.requestedRole] ?? profile.requestedRole)),
    profile.createdAt && h('div', {}, h('dt', { class: 'text-muted' }, 'Requested on'), h('dd', {}, formatDateTime(profile.createdAt))),
  ) : null;

  let verify = null;
  if (profile?.status === 'pending' && !isUsernameAccount(user.email)) {
    if (user.emailVerified) {
      verify = h('p', { class: 'text-sm' }, icon('check-circle', { size: 'sm' }), ' Your email address is verified.');
    } else {
      const resend = h('button', { type: 'button', class: 'btn btn--sm' }, 'Resend verification email');
      const refresh = h('button', { type: 'button', class: 'btn btn--sm btn--ghost' }, icon('refresh', { size: 'sm' }), 'I have verified it');
      resend.addEventListener('click', async () => {
        resend.disabled = true;
        try {
          await sendEmailVerification(auth.currentUser);
          message.show('success', `A new verification link was sent to ${user.email}.`);
        } catch (err) {
          message.show('error', mapAuthError(err));
        } finally { resend.disabled = false; }
      });
      refresh.addEventListener('click', async () => {
        await auth.currentUser.reload().catch(() => {});
        if (auth.currentUser.emailVerified) render(auth.currentUser, current);
        else message.show('info', 'Your email address is not verified yet. Open the link in the email we sent you.');
      });
      verify = h('div', { class: 'stack stack--sm' },
        h('p', { class: 'text-sm' }, 'Please confirm your email address using the link we sent to ', h('strong', {}, user.email), '.'),
        h('div', { class: 'cluster' }, resend, refresh));
    }
  }

  const signOut = h('button', { type: 'button', class: 'btn btn--block' }, icon('logout'), 'Sign out');
  signOut.addEventListener('click', () => signOutUser());

  setPage(
    h('h1', {}, 'Account status'),
    alertBox({ type: state.type, title: state.title, message: state.text }),
    profile?.statusReason && profile.status !== 'pending' && h('p', {}, h('strong', {}, 'Reason: '), profile.statusReason),
    details,
    verify,
    message.el,
    signOut,
  );
}

let current = null;
function render(user, profile) { current = profile; view(user, profile); }

async function main() {
  showSchoolName();
  const onPendingPage = (p) => routeFor(p) === '/pending.html';
  const { user, profile } = await requireUser({
    allow: onPendingPage,
    onChange: (p) => render(auth.currentUser, p),
  });
  render(user, profile);
}

main();
