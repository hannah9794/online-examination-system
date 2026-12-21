// Modal dialogs built on the native <dialog> element: focus is trapped, the page behind is inert,
// Escape closes, and focus returns to the element that opened it.
import { h, icon, uid, append } from '../core/dom.js';

/**
 * Open a dialog. Resolves with the value of the action pressed, or null if dismissed.
 * @param {{ title: string, content?: any, actions?: {label: string, value: any, variant?: string, autofocus?: boolean}[],
 *           size?: 'wide', variant?: 'danger'|'warning', iconName?: string, dismissible?: boolean,
 *           onAction?: (value, dialog) => boolean|Promise<boolean> }} opts
 *   onAction may return false to keep the dialog open (e.g. form validation failed).
 */
export function openDialog({ title, content = null, actions = [{ label: 'Close', value: null }], size, variant, iconName, dismissible = true, onAction } = {}) {
  const opener = document.activeElement;
  const titleId = uid('dialog-title');
  const bodyId = uid('dialog-body');

  return new Promise((resolve) => {
    let result = null;
    const buttons = actions.map((a) => h('button', {
      type: 'button',
      class: `btn ${a.variant ? `btn--${a.variant}` : ''}`,
      'data-autofocus': a.autofocus ? 'true' : null,
      onclick: async (e) => {
        if (onAction) {
          const btn = e.currentTarget;
          btn.setAttribute('aria-busy', 'true');
          let keepOpen = false;
          try { keepOpen = (await onAction(a.value, dialog)) === false; } finally { btn.removeAttribute('aria-busy'); }
          if (keepOpen) return;
        }
        result = a.value;
        dialog.close();
      },
    }, a.label));

    const dialog = h('dialog', {
      class: ['dialog', size === 'wide' && 'dialog--wide', variant && `dialog--${variant}`],
      'aria-labelledby': titleId,
      'aria-describedby': bodyId,
    },
      h('div', { class: 'dialog__header' },
        iconName && h('span', { class: 'dialog__icon' }, icon(iconName)),
        h('h2', { class: 'dialog__title', id: titleId }, title),
        dismissible && h('button', { type: 'button', class: 'btn btn--ghost btn--icon btn--sm', 'aria-label': 'Close dialog', onclick: () => dialog.close() }, icon('close'))),
      append(h('div', { class: 'dialog__body', id: bodyId }), typeof content === 'string' ? h('p', {}, content) : content),
      h('div', { class: 'dialog__footer' }, buttons));

    dialog.addEventListener('cancel', (e) => { if (!dismissible) e.preventDefault(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (opener && typeof opener.focus === 'function' && opener.isConnected) opener.focus();
      resolve(result);
    });

    document.body.append(dialog);
    dialog.showModal();
    const preferred = dialog.querySelector('[data-autofocus="true"]');
    if (preferred) preferred.focus();
  });
}

/**
 * Ask the user to confirm an action. Resolves true/false.
 * Destructive confirmations put initial focus on Cancel so Enter never deletes by accident.
 */
export async function confirmDialog({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false, details = null } = {}) {
  const value = await openDialog({
    title,
    variant: danger ? 'danger' : 'warning',
    iconName: danger ? 'trash' : 'alert',
    content: [h('p', {}, message), details],
    actions: [
      { label: cancelLabel, value: false, autofocus: danger },
      { label: confirmLabel, value: true, variant: danger ? 'danger' : 'primary', autofocus: !danger },
    ],
  });
  return value === true;
}
