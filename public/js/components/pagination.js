// Previous/next pagination that matches Firestore cursor queries (no page numbers needed).
import { h, icon } from '../core/dom.js';
import { formatNumber } from '../core/format.js';

export function createPagination({ onPrev, onNext, onPageSize, pageSize = 20, pageSizes = [10, 20, 50] } = {}) {
  const summary = h('span', { role: 'status', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'btn btn--sm', onclick: () => onPrev?.() }, icon('chevron-left', { size: 'sm' }), 'Previous');
  const next = h('button', { type: 'button', class: 'btn btn--sm', onclick: () => onNext?.() }, 'Next', icon('chevron-right', { size: 'sm' }));
  const sizeId = `page-size-${Math.random().toString(36).slice(2, 8)}`;
  const size = h('select', { class: 'select', id: sizeId, onchange: (e) => onPageSize?.(Number(e.target.value)) },
    pageSizes.map((n) => h('option', { value: n, selected: n === pageSize }, String(n))));
  const el = h('nav', { class: 'pagination', 'aria-label': 'Pagination' },
    summary,
    h('div', { class: 'pagination__controls' },
      h('label', { class: 'pagination__size', for: sizeId }, 'Rows per page', size), prev, next));
  return {
    el,
    /** @param {{from: number, to: number, total?: number, hasPrev: boolean, hasNext: boolean}} s */
    update({ from, to, total, hasPrev, hasNext }) {
      summary.textContent = to === 0 ? 'No results'
        : `Showing ${formatNumber(from)}–${formatNumber(to)}${Number.isFinite(total) ? ` of ${formatNumber(total)}` : ''}`;
      prev.disabled = !hasPrev;
      next.disabled = !hasNext;
    },
  };
}
