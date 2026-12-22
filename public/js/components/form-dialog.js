// A dialog containing a validated form. The dialog stays open until onSubmit succeeds;
// errors thrown by onSubmit are shown inside the dialog (never raw technical messages).
import { h, render } from '../core/dom.js';
import { openDialog } from './dialog.js';
import { alertBox } from './states.js';

/**
 * @param {{ title: string, fields: object[], intro?: any, submitLabel?: string, size?: 'wide',
 *           layout?: (fields) => any, onSubmit: (values) => Promise<any>, errorMessage?: (err) => string }} cfg
 * @returns {Promise<any>} onSubmit's result, or null if cancelled
 */
export async function formDialog(cfg) {
  const message = h('div');
  const form = h('form', { class: 'form', novalidate: true, onsubmit: (e) => e.preventDefault() },
    message, cfg.intro ?? null, cfg.layout ? cfg.layout(cfg.fields) : cfg.fields.map((f) => f.el));
  let result = null;
  const value = await openDialog({
    title: cfg.title,
    size: cfg.size,
    content: form,
    actions: [{ label: 'Cancel', value: null }, { label: cfg.submitLabel ?? 'Save', value: 'submit', variant: 'primary' }],
    onAction: async (v) => {
      if (v !== 'submit') return true;
      render(message);
      const invalid = cfg.fields.filter((f) => f.validate());
      if (invalid.length) { invalid[0].input.focus(); return false; }
      const values = Object.fromEntries(cfg.fields.map((f) => [f.name, f.value]));
      try {
        result = await cfg.onSubmit(values);
        return true;
      } catch (err) {
        if (!err?.userMessage) console.error(err);
        render(message, alertBox({ type: 'error', message: cfg.errorMessage?.(err) ?? friendlyError(err) }));
        message.scrollIntoView({ block: 'nearest' });
        return false;
      }
    },
  });
  return value === 'submit' ? result : null;
}

/** Map Firestore/validation errors to plain language. */
export function friendlyError(err) {
  if (err?.userMessage) return err.userMessage;
  switch (err?.code) {
    case 'permission-denied': return 'You do not have permission to make this change, or the information is not valid. Refresh and try again.';
    case 'unavailable': return 'Could not connect. Check your internet connection and try again.';
    case 'already-exists': return 'A record with this ID already exists.';
    case 'not-found': return 'This record no longer exists. Refresh the page.';
    case 'resource-exhausted': return 'The daily free usage limit has been reached. Try again tomorrow.';
    default: return 'The change could not be saved. Please try again.';
  }
}

/** Throw a validation error with a message meant for the user. */
export function userError(message) {
  const e = new Error(message);
  e.userMessage = message;
  return e;
}
