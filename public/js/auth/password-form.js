// Change-password form used by the forced first-login change and every portal's Settings › Password.
// Firebase requires a recent sign-in, so the current password is confirmed first.
import { auth, db } from '../core/firebase.js';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from '../core/sdk/auth.js';
import { doc, updateDoc, serverTimestamp } from '../core/sdk/firestore.js';
import { required, password } from '../core/validate.js';
import { mapAuthError } from '../core/session.js';
import { field, createForm } from '../components/form.js';
import { h, render } from '../core/dom.js';
import { alertBox } from '../components/states.js';

/**
 * @param {{ profile: object, onDone?: () => void, submitLabel?: string }} opts
 * @returns {HTMLElement} the form with its message area
 */
export function passwordForm({ profile, onDone, submitLabel = 'Change password' }) {
  const message = h('div');
  const current = field({ name: 'current', label: 'Current password', type: 'password', required: true, autocomplete: 'current-password',
    validators: [required('Current password')] });
  const next = field({ name: 'next', label: 'New password', type: 'password', required: true, autocomplete: 'new-password',
    hint: 'At least 8 characters, with letters and numbers. Do not reuse your current password.',
    validators: [required('New password'), password(), (v) => (v && v === current.value ? 'Choose a password different from your current one.' : null)] });
  const confirm = field({ name: 'confirm', label: 'Confirm new password', type: 'password', required: true, autocomplete: 'new-password',
    validators: [required('Confirm new password'), (v) => (v === next.value ? null : 'The passwords do not match.')] });
  const username = h('input', { type: 'text', name: 'username', autocomplete: 'username', value: auth.currentUser?.email ?? '', hidden: true, readonly: true });

  const { form } = createForm({
    fields: [current, next, confirm],
    submitLabel,
    onSubmit: async (values, { form: f }) => {
      render(message);
      const user = auth.currentUser;
      try {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, values.current));
      } catch (err) {
        const wrong = ['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials'].includes(err?.code);
        render(message, alertBox({ type: 'error', message: wrong ? 'Your current password is incorrect.' : mapAuthError(err) }));
        current.input.focus();
        return;
      }
      try {
        await updatePassword(user, values.next);
      } catch (err) {
        render(message, alertBox({ type: 'error', message: mapAuthError(err) }));
        return;
      }
      if (profile?.mustChangePassword) {
        try {
          await updateDoc(doc(db, 'users', user.uid), { mustChangePassword: false, updatedAt: serverTimestamp() });
        } catch {
          render(message, alertBox({ type: 'error', message: 'Your password was changed, but your account could not be updated. Check your connection and try again.' }));
          return;
        }
      }
      f.reset();
      render(message, alertBox({ type: 'success', message: 'Your password has been changed.' }));
      onDone?.();
    },
  });
  form.prepend(username);
  return h('div', { class: 'stack' }, message, form);
}
