// Toast notifications. Errors stay until dismissed (role="alert"); others auto-dismiss (role="status").
import { h, icon } from '../core/dom.js';

const ICONS = { success: 'check-circle', info: 'info', warning: 'alert', error: 'error' };
let container;

function region() {
  if (!container || !container.isConnected) {
    container = h('div', { class: 'toasts', role: 'region', 'aria-label': 'Notifications' });
    document.body.append(container);
  }
  return container;
}

/**
 * Show a toast. Returns a function that dismisses it.
 * @param {{type?: 'success'|'info'|'warning'|'error', title?: string, message: string, timeout?: number}} opts
 */
export function toast({ type = 'info', title = '', message = '', timeout } = {}) {
  const persistent = type === 'error' && timeout === undefined;
  const el = h('div', { class: `toast toast--${type}`, role: type === 'error' ? 'alert' : 'status' },
    icon(ICONS[type] ?? 'info'),
    h('div', { class: 'toast__body' }, title && h('strong', { class: 'toast__title' }, title), message && h('span', {}, message)),
    h('button', { type: 'button', class: 'btn btn--ghost btn--icon btn--sm', 'aria-label': 'Dismiss notification', onclick: () => dismiss() }, icon('close')));
  region().append(el);
  let timer;
  const dismiss = () => { clearTimeout(timer); el.remove(); };
  if (!persistent) timer = setTimeout(dismiss, timeout ?? 5000);
  return dismiss;
}

toast.success = (message, title) => toast({ type: 'success', message, title });
toast.info = (message, title) => toast({ type: 'info', message, title });
toast.warning = (message, title) => toast({ type: 'warning', message, title });
toast.error = (message, title) => toast({ type: 'error', message, title });
