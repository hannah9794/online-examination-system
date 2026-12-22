// Forced password change (accounts created by the school with a temporary password).
import { h } from '../core/dom.js';
import { requireUser, routeFor, signOutUser, PORTAL_PATHS } from '../core/session.js';
import { alertBox } from '../components/states.js';
import { passwordForm } from '../auth/password-form.js';
import { showSchoolName, setPage } from '../auth/public-page.js';

async function main() {
  showSchoolName();
  // Active accounts only. The form itself moves the user on once the new password is saved,
  // so the live profile listener must not redirect when mustChangePassword turns false.
  const { profile } = await requireUser({ allow: (p) => p?.status === 'active' && Boolean(PORTAL_PATHS[p.role]) });
  const signOut = h('button', { type: 'button', class: 'btn btn--ghost btn--block' }, 'Sign out instead');
  signOut.addEventListener('click', () => signOutUser());
  setPage(
    h('h1', {}, 'Change your password'),
    profile.mustChangePassword
      ? alertBox({ type: 'info', message: `Welcome, ${profile.displayName}. Please replace the temporary password you were given with one only you know.` })
      : h('p', { class: 'text-muted' }, 'Choose a new password for your account.'),
    passwordForm({
      profile,
      submitLabel: 'Save new password',
      onDone: () => location.replace(routeFor({ ...profile, mustChangePassword: false })),
    }),
    signOut,
  );
}

main();
