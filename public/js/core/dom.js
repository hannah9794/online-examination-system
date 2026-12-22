// Safe DOM construction. All text goes through text nodes, never innerHTML,
// so names, questions and announcements entered by users cannot inject markup (XSS).

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_SPRITE = '/assets/icons/sprite.svg';

/**
 * Create an element.
 *   h('button', { class: 'btn', type: 'button', onclick: fn, 'aria-label': 'Close' }, 'Text', childNode)
 * Props: class, dataset {}, style {} (CSSOM, CSP-safe), on* handlers, boolean attributes, other attributes.
 * Children: strings/numbers (as text), Nodes, arrays, null/undefined/false (skipped).
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  applyProps(el, props);
  append(el, children);
  return el;
}

function applyProps(el, props) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'innerHTML' || key === 'outerHTML') throw new Error('innerHTML is not allowed; use h() children.');
    if (key === 'class' || key === 'className') el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value' && 'value' in el) el.value = value;
    else if (key === 'checked' || key === 'selected' || key === 'disabled' || key === 'hidden' || key === 'required' || key === 'multiple' || key === 'readOnly') el[key] = Boolean(value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
}

/** Append children (see h()) to a parent node. */
export function append(parent, children) {
  for (const child of [children].flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

/** Remove all children. */
export function clear(el) {
  el.replaceChildren();
  return el;
}

/** Replace all children of el with the given children. */
export function render(el, ...children) {
  clear(el);
  return append(el, children);
}

/** An icon from the sprite. Decorative by default; pass label for a meaningful icon. */
export function icon(name, { size = '', label = '', className = '' } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', ['icon', size && `icon--${size}`, className].filter(Boolean).join(' '));
  svg.setAttribute('focusable', 'false');
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `${ICON_SPRITE}#${name}`);
  svg.append(use);
  return svg;
}

let idCounter = 0;
/** Unique id for label/aria wiring. */
export function uid(prefix = 'id') {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

export const qs = (selector, root = document) => root.querySelector(selector);
export const qsa = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Debounce a function (search inputs, autosave). */
export function debounce(fn, wait = 300) {
  let t;
  const debounced = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
  debounced.cancel = () => clearTimeout(t);
  return debounced;
}

/** Elements that can receive keyboard focus inside a container. */
export function focusable(root) {
  return qsa('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
    .filter((el) => !el.closest('[hidden], [inert]') && el.getClientRects().length > 0);
}
