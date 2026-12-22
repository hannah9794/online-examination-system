// Portal layout shared by the admin, teacher and student portals:
// skip link, expandable grouped sidebar, top bar with user menu, main region.
//
// Behaviour
//  * ≥1024px: full sidebar; the toggle collapses it to an icon rail (remembered per device).
//  * 768–1023px: icon rail by default; the toggle expands it.
//  * <768px: off-canvas drawer opened from the top bar; Escape or the backdrop closes it,
//    and the rest of the page is inert while it is open.
//  * Groups expand/collapse with aria-expanded; the group holding the current page opens automatically.
import { h, icon, focusable } from '../core/dom.js';
import { initials, ROLE_LABELS } from '../core/format.js';

const MOBILE = '(max-width: 767.98px)';
const TABLET = '(max-width: 1023.98px)';
const PREF_KEY = 'bsems:sidebar';

/**
 * @param {{ portal: 'admin'|'teacher'|'student', portalLabel: string,
 *           nav: ({id: string, label: string, icon: string, href?: string,
 *                  children?: {label: string, href: string, badge?: number}[]})[],
 *           user: {displayName: string, role: string},
 *           userMenu?: {label: string, href?: string, icon?: string, onSelect?: () => void}[],
 *           onSignOut?: () => void, homeHref?: string, root?: HTMLElement }} cfg
 */
export function mountAppShell(cfg) {
  const root = cfg.root ?? document.body;
  document.documentElement.dataset.portal = cfg.portal;
  const mqMobile = window.matchMedia(MOBILE);
  const mqTablet = window.matchMedia(TABLET);

  // ------------------------------------------------------------ sidebar
  const groups = new Map(); // id → { button, list }
  const links = [];         // { a, href, groupId }

  const navList = h('ul', { class: 'nav' }, cfg.nav.map((item) => {
    if (!item.children) {
      const a = h('a', { class: 'nav__item', href: item.href, title: item.label },
        icon(item.icon), h('span', { class: 'nav__label' }, item.label));
      links.push({ a, href: item.href, groupId: null });
      return h('li', {}, a);
    }
    const listId = `nav-${item.id}`;
    const totalBadge = item.children.reduce((n, c) => n + (c.badge || 0), 0);
    const button = h('button', { type: 'button', class: 'nav__item', 'aria-expanded': 'false', 'aria-controls': listId, title: item.label },
      icon(item.icon), h('span', { class: 'nav__label' }, item.label),
      totalBadge ? h('span', { class: 'nav__badge', 'aria-label': `${totalBadge} pending` }, String(totalBadge)) : null,
      icon('chevron-down', { size: 'sm', className: 'nav__chevron' }));
    const list = h('ul', { class: 'nav__sub', id: listId, hidden: true }, item.children.map((c) => {
      const a = h('a', { class: 'nav__item', href: c.href },
        h('span', { class: 'nav__label' }, c.label),
        c.badge ? h('span', { class: 'nav__badge', 'aria-label': `${c.badge} pending` }, String(c.badge)) : null);
      links.push({ a, href: c.href, groupId: item.id });
      return h('li', {}, a);
    }));
    groups.set(item.id, { button, list });
    button.addEventListener('click', () => {
      // In the icon rail, a group click expands the sidebar so its pages are visible.
      if (app.dataset.sidebar === 'rail' && !mqMobile.matches) {
        setSidebar('expanded', true);
        setGroup(item.id, true);
        list.querySelector('a')?.focus();
        return;
      }
      setGroup(item.id, button.getAttribute('aria-expanded') !== 'true');
    });
    return h('li', {}, button, list);
  }));

  const sidebar = h('aside', { class: 'sidebar', id: 'sidebar', 'aria-label': 'Main navigation' },
    h('a', { class: 'sidebar__brand', href: cfg.homeHref ?? '#/' },
      h('img', { src: '/assets/img/favicon.svg', alt: '' }),
      h('span', { class: 'sidebar__brand-text' }, 'BSEMS', h('span', { class: 'sidebar__brand-sub' }, cfg.portalLabel))),
    h('nav', { class: 'sidebar__nav', 'aria-label': `${cfg.portalLabel} sections` }, navList),
    h('div', { class: 'sidebar__footer' },
      h('button', { type: 'button', class: 'nav__item', title: 'Sign out', onclick: () => cfg.onSignOut?.() },
        icon('logout'), h('span', { class: 'nav__label' }, 'Sign out'))));

  // ------------------------------------------------------------ top bar
  const toggle = h('button', { type: 'button', class: 'btn btn--ghost btn--icon', 'aria-controls': 'sidebar' }, icon('menu'));
  const userMenu = buildUserMenu(cfg);
  // The visible page heading (h1) lives in the page itself; the top bar repeats it for orientation only.
  const topbarTitle = h('span', { class: 'topbar__title', 'aria-hidden': 'true' });
  const topbar = h('header', { class: 'topbar' }, toggle, topbarTitle, h('div', { class: 'topbar__actions' }, userMenu.el));

  const main = h('main', { class: 'main', id: 'main', tabindex: '-1' });
  const backdrop = h('div', { class: 'app__backdrop', 'aria-hidden': 'true', onclick: () => setDrawer(false) });
  const body = h('div', { class: 'app__body' }, topbar, main);
  const app = h('div', { class: 'app' }, sidebar, backdrop, body);
  const skip = h('a', { class: 'skip-link', href: '#main', onclick: (e) => { e.preventDefault(); main.focus(); } }, 'Skip to main content');

  root.replaceChildren(skip, app);

  // ------------------------------------------------------------ state
  function setGroup(id, open) {
    const g = groups.get(id);
    if (!g) return;
    g.button.setAttribute('aria-expanded', String(open));
    g.list.hidden = !open;
  }

  function setSidebar(mode, remember = false) {
    app.dataset.sidebar = mode;
    if (remember) localStorage.setItem(PREF_KEY, mode);
    syncToggle();
  }

  function setDrawer(open) {
    app.dataset.drawer = open ? 'open' : 'closed';
    body.inert = open;
    syncToggle();
    if (open) (focusable(sidebar)[0] ?? sidebar).focus();
    else if (mqMobile.matches) toggle.focus();
  }

  function syncToggle() {
    if (mqMobile.matches) {
      const open = app.dataset.drawer === 'open';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    } else {
      const expanded = app.dataset.sidebar !== 'rail';
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.setAttribute('aria-label', expanded ? 'Collapse navigation' : 'Expand navigation');
    }
  }

  function applyBreakpoint() {
    if (mqMobile.matches) {
      app.dataset.drawer = 'closed';
      body.inert = false;
    } else {
      app.dataset.drawer = 'closed';
      body.inert = false;
      const saved = localStorage.getItem(PREF_KEY);
      app.dataset.sidebar = saved ?? (mqTablet.matches ? 'rail' : 'expanded');
    }
    syncToggle();
  }

  toggle.addEventListener('click', () => {
    if (mqMobile.matches) setDrawer(app.dataset.drawer !== 'open');
    else setSidebar(app.dataset.sidebar === 'rail' ? 'expanded' : 'rail', true);
  });
  mqMobile.addEventListener('change', applyBreakpoint);
  mqTablet.addEventListener('change', applyBreakpoint);
  sidebar.addEventListener('keydown', (e) => { if (e.key === 'Escape' && app.dataset.drawer === 'open') setDrawer(false); });
  sidebar.addEventListener('click', (e) => { if (e.target.closest('a') && mqMobile.matches) setDrawer(false); });
  applyBreakpoint();

  // ------------------------------------------------------------ public API
  return {
    app, main, sidebar,
    /** Mark the link for `href` as the current page and open its group. */
    setActive(href) {
      for (const { a, href: linkHref, groupId } of links) {
        const current = linkHref === href;
        if (current) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
        if (current && groupId) setGroup(groupId, true);
      }
      for (const [id, g] of groups) {
        g.button.classList.toggle('nav__item--group-active', links.some((l) => l.groupId === id && l.href === href));
      }
    },
    /** Page title in the top bar and the document title. */
    setTitle(text) {
      topbarTitle.textContent = text;
      document.title = `${text} — BSEMS`;
    },
    setGroup,
    closeDrawer: () => setDrawer(false),
  };
}

function buildUserMenu(cfg) {
  const menuId = 'user-menu-list';
  const button = h('button', { type: 'button', class: 'user-menu__button', 'aria-expanded': 'false', 'aria-controls': menuId },
    h('span', { class: 'user-menu__avatar', 'aria-hidden': 'true' }, initials(cfg.user.displayName)),
    h('span', { class: 'user-menu__text' },
      h('span', { class: 'user-menu__name' }, cfg.user.displayName),
      h('span', { class: 'user-menu__role' }, ROLE_LABELS[cfg.user.role] ?? cfg.user.role)),
    h('span', { class: 'visually-hidden' }, 'Account menu'),
    icon('chevron-down', { size: 'sm' }));
  const items = (cfg.userMenu ?? []).map((m) => h('li', {}, m.href
    ? h('a', { class: 'menu__item', href: m.href }, m.icon && icon(m.icon), m.label)
    : h('button', { type: 'button', class: 'menu__item', onclick: () => { close(); m.onSelect?.(); } }, m.icon && icon(m.icon), m.label)));
  const list = h('ul', { class: 'menu', id: menuId, hidden: true },
    items,
    items.length ? h('li', { class: 'menu__divider', 'aria-hidden': 'true' }) : null,
    h('li', {}, h('button', { type: 'button', class: 'menu__item menu__item--danger', onclick: () => { close(); cfg.onSignOut?.(); } }, icon('logout'), 'Sign out')));
  const el = h('div', { class: 'user-menu' }, button, list);

  function open() { list.hidden = false; button.setAttribute('aria-expanded', 'true'); list.querySelector('a, button')?.focus(); }
  function close(returnFocus = false) {
    if (list.hidden) return;
    list.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (returnFocus) button.focus();
  }
  button.addEventListener('click', () => (list.hidden ? open() : close()));
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(true); });
  document.addEventListener('click', (e) => { if (!el.contains(e.target)) close(); });
  el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget)) close(); });
  return { el };
}
