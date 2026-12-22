// Search and filter bar shown above tables.
import { h, icon, uid, debounce } from '../core/dom.js';

/**
 * @param {{ searchLabel?: string, searchPlaceholder?: string,
 *           filters?: {name: string, label: string, options: {value: string, label: string}[]}[],
 *           actions?: Node[], onChange: (state: {search: string, [name]: string}) => void }} cfg
 */
export function createToolbar({ searchLabel = 'Search', searchPlaceholder = 'Search…', filters = [], actions = [], onChange }) {
  const state = { search: '' };
  const emit = () => onChange?.({ ...state });
  const debounced = debounce(emit, 300);

  const searchId = uid('search');
  const search = h('input', { class: 'input', type: 'search', id: searchId, placeholder: searchPlaceholder, autocomplete: 'off',
    oninput: (e) => { state.search = e.target.value.trim(); debounced(); } });

  const filterEls = filters.map((f) => {
    const id = uid(`filter-${f.name}`);
    state[f.name] = '';
    return h('div', { class: 'field toolbar__filter' },
      h('label', { class: 'field__label text-sm', for: id }, f.label),
      h('select', { class: 'select', id, onchange: (e) => { state[f.name] = e.target.value; emit(); } },
        h('option', { value: '' }, 'All'), f.options.map((o) => h('option', { value: o.value }, o.label))));
  });

  const el = h('div', { class: 'toolbar', role: 'search' },
    h('div', { class: 'field toolbar__search' },
      h('label', { class: 'field__label text-sm', for: searchId }, searchLabel),
      h('div', { class: 'input-group' }, h('span', { class: 'input-group__icon' }, icon('search', { size: 'sm' })), search)),
    filterEls,
    actions.length ? h('div', { class: 'cluster' }, actions) : null);
  return { el, state, focus: () => search.focus() };
}
