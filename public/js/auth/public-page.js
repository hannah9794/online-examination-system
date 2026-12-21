// Shared set-up for the public (signed-out) pages: school name in the brand, page body helpers.
import { h, render } from '../core/dom.js';
import { IS_CONFIGURED } from '../core/firebase.js';
import { getSchoolPublic } from '../services/settings.js';
import { alertBox } from '../components/states.js';

/** Fill the brand line with the school's name (public settings/school). */
export async function showSchoolName() {
  if (!IS_CONFIGURED) return null;
  const school = await getSchoolPublic();
  if (school?.name) document.querySelectorAll('[data-school-name]').forEach((el) => { el.textContent = school.name; });
  return school;
}

/** Replace the card body. The first child should be the page <h1>. */
export function setPage(...children) {
  const page = document.getElementById('page');
  render(page, ...children);
  return page;
}

/** Card body for "not configured yet" (real Firebase settings missing off localhost). */
export function notConfigured(title) {
  setPage(h('h1', {}, title), alertBox({
    type: 'warning', title: 'Not configured yet',
    message: 'The Firebase project settings have not been added to js/config/firebase-config.js.',
  }));
}

/** A row of links under a form. */
export function linkRow(...links) {
  return h('p', { class: 'public__links' }, links.filter(Boolean).map(([href, text]) => h('a', { href }, text)));
}

/** Message area announced to screen readers; call .show(type, text) / .clear(). */
export function messageArea() {
  const el = h('div', { class: 'stack stack--sm' });
  return {
    el,
    show(type, message, title = '') { render(el, alertBox({ type, title, message })); },
    clear() { render(el); },
  };
}
