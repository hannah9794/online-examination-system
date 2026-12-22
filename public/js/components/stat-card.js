// Compact statistic for dashboards.
import { h, icon } from '../core/dom.js';
import { formatNumber } from '../core/format.js';

export function statCard({ label, value, iconName, meta = '', href = null }) {
  const display = typeof value === 'number' ? formatNumber(value) : (value ?? '—');
  return h(href ? 'a' : 'div', { class: 'stat', href },
    h('span', { class: 'stat__label' }, iconName && icon(iconName), label),
    h('span', { class: 'stat__value' }, display),
    meta && h('span', { class: 'stat__meta' }, meta));
}
