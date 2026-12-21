// Accessible form fields with inline validation.
// Every input has a visible <label>; hints and errors are linked with aria-describedby.
import { h, icon, uid } from '../core/dom.js';
import { check } from '../core/validate.js';

/**
 * Create a field.
 * @param {{ name: string, label: string, type?: string, value?: any, required?: boolean, hint?: string,
 *           options?: {value: string, label: string}[], placeholder?: string, autocomplete?: string,
 *           validators?: Function[], rows?: number, attrs?: object, optionalText?: boolean }} cfg
 * type: text | email | password | number | date | datetime-local | tel | select | textarea | checkbox
 */
export function field(cfg) {
  const id = uid(`f-${cfg.name}`);
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const type = cfg.type ?? 'text';
  const common = {
    id, name: cfg.name, required: cfg.required, 'aria-describedby': cfg.hint ? hintId : null,
    autocomplete: cfg.autocomplete, placeholder: type === 'select' ? null : cfg.placeholder, ...(cfg.attrs ?? {}),
  };

  let input;
  if (type === 'select') {
    input = h('select', { ...common, class: 'select' },
      cfg.placeholder !== undefined && h('option', { value: '' }, cfg.placeholder || 'Select…'),
      (cfg.options ?? []).map((o) => h('option', { value: o.value, selected: String(o.value) === String(cfg.value ?? '') }, o.label)));
  } else if (type === 'textarea') {
    input = h('textarea', { ...common, class: 'textarea', rows: cfg.rows ?? 4 }, cfg.value ?? '');
  } else if (type === 'checkbox') {
    input = h('input', { ...common, type: 'checkbox', checked: Boolean(cfg.value) });
  } else {
    input = h('input', { ...common, class: 'input', type, value: cfg.value ?? '' });
  }

  const errorEl = h('p', { class: 'field__error', id: errorId, hidden: true });
  const hintEl = cfg.hint ? h('p', { class: 'field__hint', id: hintId }, cfg.hint) : null;

  let el;
  if (type === 'checkbox') {
    el = h('div', { class: 'field' }, h('label', { class: 'choice', for: id }, input, h('span', {}, cfg.label)), hintEl, errorEl);
  } else {
    const label = h('label', { class: 'field__label', for: id }, cfg.label,
      cfg.required ? h('span', { class: 'field__required', 'aria-hidden': 'true' }, '*') : (cfg.optionalText && h('span', { class: 'field__optional' }, ' (optional)')));
    let control = input;
    if (type === 'password') control = passwordToggle(input);
    el = h('div', { class: 'field' }, label, control, hintEl, errorEl);
  }

  const api = {
    el, input, name: cfg.name, label: cfg.label,
    get value() { return type === 'checkbox' ? input.checked : input.value; },
    set value(v) { if (type === 'checkbox') input.checked = Boolean(v); else input.value = v ?? ''; },
    setError(message) {
      if (message) {
        errorEl.replaceChildren(icon('error', { size: 'sm' }), h('span', {}, message));
        errorEl.hidden = false;
        input.setAttribute('aria-invalid', 'true');
        input.setAttribute('aria-describedby', [cfg.hint && hintId, errorId].filter(Boolean).join(' '));
      } else {
        errorEl.hidden = true;
        errorEl.replaceChildren();
        input.removeAttribute('aria-invalid');
        if (cfg.hint) input.setAttribute('aria-describedby', hintId); else input.removeAttribute('aria-describedby');
      }
    },
    validate() {
      const err = check(api.value, cfg.validators ?? []);
      api.setError(err);
      return err;
    },
  };
  // Validate on leaving the field; once invalid, re-check while typing so the error clears promptly.
  input.addEventListener('blur', () => { if (input.value !== '' || input.hasAttribute('aria-invalid')) api.validate(); });
  input.addEventListener('input', () => { if (input.hasAttribute('aria-invalid')) api.validate(); });
  return api;
}

function passwordToggle(input) {
  const btn = h('button', { type: 'button', class: 'btn btn--ghost btn--icon btn--sm', 'aria-label': 'Show password', 'aria-pressed': 'false' }, icon('eye'));
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  });
  return h('div', { class: 'input-group input-group--action' }, input, h('span', { class: 'input-group__action' }, btn));
}

/**
 * Build a <form> from fields and wire submission with validation.
 * onSubmit receives { name: value } and may be async; the submit button shows a busy state meanwhile.
 * On invalid submit: an error summary is shown and focus moves to the first invalid field.
 */
export function createForm({ fields, submitLabel = 'Save', cancel = null, onSubmit, layout = null }) {
  const summary = h('div', { class: 'form-summary', hidden: true, tabindex: '-1' });
  const submit = h('button', { type: 'submit', class: 'btn btn--primary' }, submitLabel);
  const form = h('form', { class: 'form', novalidate: true },
    summary,
    layout ? layout(fields) : fields.map((f) => f.el),
    h('div', { class: 'form__actions' }, cancel, submit));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const invalid = fields.filter((f) => f.validate());
    if (invalid.length) {
      summary.replaceChildren(
        h('div', { class: 'alert alert--error', role: 'alert' }, icon('error'),
          h('div', { class: 'alert__body' }, h('strong', { class: 'alert__title' }, `Please correct ${invalid.length === 1 ? 'this field' : `these ${invalid.length} fields`}:`),
            h('ul', {}, invalid.map((f) => h('li', {}, h('a', { href: `#${f.input.id}`, onclick: (ev) => { ev.preventDefault(); f.input.focus(); } }, f.label)))))));
      summary.hidden = false;
      invalid[0].input.focus();
      return;
    }
    summary.hidden = true;
    const values = Object.fromEntries(fields.map((f) => [f.name, f.value]));
    submit.setAttribute('aria-busy', 'true');
    submit.disabled = true;
    try {
      await onSubmit?.(values, { form, fields });
    } finally {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
    }
  });
  return { form, fields, submit, summary };
}
