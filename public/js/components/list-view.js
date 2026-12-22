// A complete list page body: toolbar (search + filters + actions) → sortable table → pagination.
// Rows are loaded once (school-sized collections: hundreds, not millions) and searched,
// filtered and paged in the browser, which keeps Firestore reads low on the free plan.
import { h } from '../core/dom.js';
import { createToolbar } from './toolbar.js';
import { createDataTable } from './data-table.js';
import { createPagination } from './pagination.js';

/**
 * @param {{ caption: string, columns: object[], rowKey?: (row) => string,
 *           load: () => Promise<object[]>, searchText?: (row) => string, searchLabel?: string,
 *           filters?: {name: string, label: string, options: {value: string, label: string}[], test: (row, value) => boolean}[],
 *           actions?: Node[], empty?: object, pageSize?: number }} cfg
 */
export function createListView(cfg) {
  let all = [];
  let state = { search: '' };
  let page = 0;
  let pageSize = cfg.pageSize ?? 20;

  const toolbar = createToolbar({
    searchLabel: cfg.searchLabel ?? 'Search',
    searchPlaceholder: 'Search…',
    filters: (cfg.filters ?? []).map(({ name, label, options }) => ({ name, label, options })),
    actions: cfg.actions ?? [],
    onChange: (s) => { state = s; page = 0; show(); },
  });
  const table = createDataTable({ caption: cfg.caption, columns: cfg.columns, rowKey: cfg.rowKey, empty: cfg.empty });
  const pagination = createPagination({
    pageSize,
    onPrev: () => { page = Math.max(0, page - 1); show(); },
    onNext: () => { page += 1; show(); },
    onPageSize: (n) => { pageSize = n; page = 0; show(); },
  });

  function filtered() {
    const q = state.search.toLowerCase();
    return all.filter((row) => (!q || (cfg.searchText?.(row) ?? '').toLowerCase().includes(q))
      && (cfg.filters ?? []).every((f) => !state[f.name] || f.test(row, state[f.name])));
  }

  function show() {
    const rows = filtered();
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    page = Math.min(page, pages - 1);
    const from = page * pageSize;
    table.setRows(rows.slice(from, from + pageSize));
    pagination.update({ from: rows.length ? from + 1 : 0, to: Math.min(from + pageSize, rows.length), total: rows.length,
      hasPrev: page > 0, hasNext: from + pageSize < rows.length });
  }

  async function reload() {
    table.setLoading();
    try {
      all = await cfg.load();
      show();
    } catch (err) {
      console.error(err);
      table.setError(reload);
    }
  }

  const el = h('section', { class: 'panel' }, toolbar.el, table.el, pagination.el);
  return { el, reload, get rows() { return all; }, setRows(rows) { all = rows; show(); } };
}
