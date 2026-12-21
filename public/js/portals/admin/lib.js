// Helpers shared by the administrator views.
import { h, icon } from '../../core/dom.js';
import { openDialog, confirmDialog } from '../../components/dialog.js';
import { alertBox } from '../../components/states.js';
import { toast } from '../../components/toast.js';
import { friendlyError } from '../../components/form-dialog.js';

/** Small button for table rows. The aria-label names the row ("Edit Basic 6 A"). */
export function rowButton(label, target, onClick, { variant = '', iconName = null } = {}) {
  return h('button', { type: 'button', class: ['btn', 'btn--sm', variant && `btn--${variant}`], 'aria-label': `${label} ${target}`, onclick: onClick },
    iconName && icon(iconName, { size: 'sm' }), label);
}

export function rowActions(...buttons) {
  return h('div', { class: 'cluster' }, buttons.filter(Boolean));
}

export function headerButton(label, iconName, onClick, variant = 'primary') {
  return h('button', { type: 'button', class: ['btn', variant && `btn--${variant}`], onclick: onClick }, iconName && icon(iconName, { size: 'sm' }), label);
}

/** Confirm, run, toast. Returns true when the action ran. */
export async function confirmThen({ title, message, confirmLabel, danger = false, run, success }) {
  if (!(await confirmDialog({ title, message, confirmLabel, danger }))) return false;
  try {
    await run();
    if (success) toast.success(success);
    return true;
  } catch (err) {
    console.error(err);
    toast.error(friendlyError(err));
    return false;
  }
}

/** Run an action with toasts (no confirmation). */
export async function attempt(run, success) {
  try {
    const r = await run();
    if (success) toast.success(success);
    return r ?? true;
  } catch (err) {
    console.error(err);
    toast.error(friendlyError(err));
    return false;
  }
}

/** Show a new login's username and one-time temporary password. */
export async function showCredentials({ name, username, password }) {
  const copy = h('button', { type: 'button', class: 'btn btn--sm' }, icon('file', { size: 'sm' }), 'Copy');
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(`Username: ${username}\nTemporary password: ${password}`); toast.success('Copied.'); } catch { toast.warning('Copy is not available. Write the details down.'); }
  });
  await openDialog({
    title: `Login created for ${name}`,
    iconName: 'key',
    dismissible: false,
    content: [
      alertBox({ type: 'warning', message: 'This password is shown only once. Give it to the person privately. They must choose a new password when they first sign in.' }),
      h('dl', { class: 'details-list credentials' },
        h('div', {}, h('dt', {}, 'Username'), h('dd', { class: 'credentials__value' }, username)),
        h('div', {}, h('dt', {}, 'Temporary password'), h('dd', { class: 'credentials__value', 'data-temp-password': '' }, password))),
      copy,
    ],
    actions: [{ label: 'Done', value: true, variant: 'primary', autofocus: true }],
  });
}

export const yesNo = (v) => (v ? 'Yes' : 'No');
