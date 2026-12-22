// Loading, empty, error and inline message states — used consistently by every view.
import { h, icon } from '../core/dom.js';

export function loadingState(text = 'Loading…') {
  return h('div', { class: 'loading', role: 'status', 'aria-live': 'polite' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), h('span', {}, text));
}

export function emptyState({ iconName = 'list', title = 'Nothing here yet', text = '', action = null } = {}) {
  return h('div', { class: 'state' },
    h('span', { class: 'state__icon' }, icon(iconName)),
    h('p', { class: 'state__title' }, title),
    text && h('p', { class: 'state__text' }, text),
    action && h('div', { class: 'state__actions' }, action));
}

/** Error state with a retry button. Never shows raw technical errors to users. */
export function errorState({ title = 'Something went wrong', text = 'The information could not be loaded. Check your connection and try again.', onRetry } = {}) {
  return h('div', { class: 'state state--error', role: 'alert' },
    h('span', { class: 'state__icon' }, icon('error')),
    h('p', { class: 'state__title' }, title),
    h('p', { class: 'state__text' }, text),
    onRetry && h('div', { class: 'state__actions' }, h('button', { type: 'button', class: 'btn', onclick: onRetry }, icon('refresh'), 'Try again')));
}

const ALERT_ICONS = { info: 'info', success: 'check-circle', warning: 'alert', error: 'error' };

/** Inline message (banner). Errors and warnings are announced immediately. */
export function alertBox({ type = 'info', title = '', message = '', children = null } = {}) {
  return h('div', { class: `alert alert--${type}`, role: type === 'error' || type === 'warning' ? 'alert' : 'status' },
    icon(ALERT_ICONS[type]),
    h('div', { class: 'alert__body' }, title && h('strong', { class: 'alert__title' }, title), message && h('span', {}, message), children));
}

export function badge(text, tone = 'neutral') {
  return h('span', { class: ['badge', tone !== 'neutral' && `badge--${tone}`] }, text);
}

/** Status → badge tone used across portals. */
export const STATUS_TONES = {
  active: 'success', approved: 'success', published: 'success', submitted: 'info', scheduled: 'info', live: 'primary',
  pending: 'warning', draft: 'neutral', marking: 'warning', returned: 'warning', in_progress: 'primary',
  suspended: 'error', rejected: 'error', disabled: 'error', timed_out: 'error', closed: 'neutral', archived: 'neutral',
};

export function statusBadge(status, label) {
  const text = label ?? String(status ?? '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  return badge(text, STATUS_TONES[status] ?? 'neutral');
}

export function skeletonLines(count = 3) {
  return h('div', { class: 'stack stack--sm', 'aria-hidden': 'true' },
    Array.from({ length: count }, (_, i) => h('span', { class: 'skeleton', style: { width: `${90 - i * 15}%` } })));
}
