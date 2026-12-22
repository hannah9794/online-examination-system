// Data table with sortable headers, loading/empty/error states and accessible markup.
import { h, icon, render } from '../core/dom.js';
import { emptyState, errorState } from './states.js';

/**
 * @param {{ caption: string, columns: {key: string, label: string, sortable?: boolean, align?: 'num'|'actions',
 *           render?: (row) => any, sortValue?: (row) => any}[], rowKey?: (row) => string,
 *           empty?: object, onSort?: (key, dir) => void }} cfg
 *   Without onSort, sorting happens in the browser on the rows provided.
 */
export function createDataTable(cfg) {
  const { columns } = cfg;
  let rows = [];
  let sort = { key: null, dir: 'ascending' };

  const thead = h('thead');
  const tbody = h('tbody');
  const status = h('div', { class: 'table-status' });
  const table = h('table', { class: 'table' }, h('caption', { class: 'visually-hidden' }, cfg.caption), thead, tbody);
  // The scroll container is focusable so keyboard users can scroll wide tables.
  const wrap = h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': cfg.caption }, table);
  const el = h('div', { class: 'data-table' }, wrap, status);

  function header() {
    render(thead, h('tr', {}, columns.map((c) => {
      const ariaSort = sort.key === c.key ? sort.dir : (c.sortable ? 'none' : null);
      const content = c.sortable
        ? h('button', { type: 'button', class: 'table__sort', dataset: { sortKey: c.key }, onclick: () => toggleSort(c.key) },
            c.label, icon(sort.key === c.key ? (sort.dir === 'ascending' ? 'chevron-up' : 'chevron-down') : 'sort', { size: 'sm' }))
        : c.label;
      return h('th', { scope: 'col', class: c.align ?? null, 'aria-sort': ariaSort }, content);
    })));
  }

  function toggleSort(key) {
    sort = { key, dir: sort.key === key && sort.dir === 'ascending' ? 'descending' : 'ascending' };
    header();
    // The header is rebuilt: keep keyboard focus on the same column's sort button.
    thead.querySelector(`[data-sort-key="${CSS.escape(key)}"]`)?.focus();
    if (cfg.onSort) cfg.onSort(sort.key, sort.dir);
    else body();
  }

  function sortedRows() {
    if (!sort.key || cfg.onSort) return rows;
    const col = columns.find((c) => c.key === sort.key);
    const val = col.sortValue ?? ((r) => r[col.key]);
    const factor = sort.dir === 'ascending' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = val(a); const y = val(b);
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) * factor;
    });
  }

  function body() {
    render(tbody, sortedRows().map((row) => h('tr', { dataset: cfg.rowKey ? { key: cfg.rowKey(row) } : {} },
      columns.map((c, i) => {
        const value = c.render ? c.render(row) : row[c.key];
        return i === 0 && !c.align ? h('th', { scope: 'row', class: 'table__primary' }, value ?? '—')
          : h('td', { class: c.align ?? null }, value ?? '—');
      }))));
  }

  header();
  const api = {
    el,
    setLoading() {
      table.setAttribute('aria-busy', 'true');
      render(tbody, Array.from({ length: 5 }, () => h('tr', { 'aria-hidden': 'true' },
        columns.map(() => h('td', {}, h('span', { class: 'skeleton' }))))));
      render(status, h('span', { class: 'visually-hidden', role: 'status' }, 'Loading…'));
    },
    setRows(next) {
      rows = next;
      table.removeAttribute('aria-busy');
      wrap.hidden = rows.length === 0;
      render(status, rows.length === 0 ? emptyState(cfg.empty ?? {}) : null);
      body();
    },
    setError(onRetry) {
      table.removeAttribute('aria-busy');
      wrap.hidden = true;
      render(status, errorState({ onRetry }));
    },
    get sort() { return { ...sort }; },
  };
  return api;
}
