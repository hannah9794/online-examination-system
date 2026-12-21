// Ranked horizontal bar chart for percentages (one series, one hue).
// Plain HTML bars: value printed at the tip, an optional dashed reference line,
// a hover/focus tooltip with details, and a "Show as table" view so nothing depends on hover.
import { h, uid } from '../core/dom.js';
import { formatNumber } from '../core/format.js';

/**
 * @param {{ caption: string, rows: {label: string, value: number, details?: string[]}[],
 *           reference?: {value: number, label: string}, valueLabel?: string }} cfg
 *   value: 0–100. details: extra lines shown in the tooltip and the table.
 */
export function barChart({ caption, rows, reference = null, valueLabel = 'Average %' }) {
  const tipId = uid('chart-tip');
  const tip = h('div', { class: 'chart__tooltip', id: tipId, role: 'tooltip', hidden: true });
  const plot = h('div', { class: 'chart__plot' });

  const show = (bar, r) => {
    tip.replaceChildren(h('strong', {}, `${formatNumber(r.value, 1)}%`), h('span', {}, r.label), ...(r.details ?? []).map((d) => h('span', { class: 'chart__tooltip-meta' }, d)));
    tip.hidden = false;
    const box = plot.getBoundingClientRect();
    const b = bar.getBoundingClientRect();
    tip.style.left = `${Math.min(b.right - box.left + 8, box.width - 180)}px`;
    tip.style.top = `${b.top - box.top - 4}px`;
  };
  const hide = () => { tip.hidden = true; };

  const list = h('ul', { class: 'chart__rows', 'aria-label': caption },
    rows.map((r) => {
      const width = Math.max(0, Math.min(100, r.value));
      const bar = h('span', { class: 'chart__bar', style: { width: `${width}%` } });
      const value = h('span', { class: 'chart__value', style: { left: `calc(${width}% + 6px)` } }, `${formatNumber(r.value, 1)}%`);
      const item = h('li', { class: 'chart__row', tabindex: '0', 'aria-describedby': tipId,
        'aria-label': `${r.label}: ${formatNumber(r.value, 1)}%${r.details?.length ? `. ${r.details.join('. ')}` : ''}`,
        onpointerenter: () => show(bar, r), onpointerleave: hide, onfocus: () => show(bar, r), onblur: hide },
      h('span', { class: 'chart__label', 'aria-hidden': 'true' }, r.label),
      h('span', { class: 'chart__track', 'aria-hidden': 'true' }, bar, value));
      return item;
    }));
  plot.append(list, tip);
  if (reference) {
    plot.append(h('span', { class: 'chart__reference', style: { left: `calc(var(--chart-label-w) + (100% - var(--chart-label-w) - var(--chart-value-w)) * ${reference.value / 100})` }, 'aria-hidden': 'true' },
      h('span', { class: 'chart__reference-label' }, `${reference.label} ${reference.value}%`)));
  }

  const axis = h('div', { class: 'chart__axis', 'aria-hidden': 'true' }, h('span', {}),
    h('span', { class: 'chart__ticks' }, [0, 25, 50, 75, 100].map((t) => h('span', { class: 'chart__tick', style: { left: `${t}%` } }, `${t}%`))));
  const table = h('table', { class: 'table table--compact' },
    h('caption', { class: 'visually-hidden' }, caption),
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Name'), h('th', { scope: 'col', class: 'num' }, valueLabel), h('th', { scope: 'col' }, 'Details'))),
    h('tbody', {}, rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.label), h('td', { class: 'num' }, formatNumber(r.value, 1)), h('td', {}, (r.details ?? []).join(' · ') || '—')))));

  return h('figure', { class: 'chart' },
    h('figcaption', { class: 'visually-hidden' }, caption),
    plot, axis,
    h('details', { class: 'chart__table' }, h('summary', {}, 'Show as table'), h('div', { class: 'table-wrap' }, table)));
}
