// Shared start-up for the three portals: guard → app shell → router → inactivity sign-out.
import { h } from '../core/dom.js';
import { requireUser, signOutUser, startIdleTimer } from '../core/session.js';
import { createRouter } from '../core/router.js';
import { mountAppShell } from '../components/app-shell.js';
import { emptyState, errorState, alertBox } from '../components/states.js';
import { getSystem } from '../services/reference.js';
import { passwordForm } from '../auth/password-form.js';

/** Standard page header used by every view. */
export function pageHeader(title, description = '', actions = null) {
  return h('div', { class: 'page-header' },
    h('div', { class: 'page-header__text' }, h('h1', {}, title), description && h('p', { class: 'page-header__desc' }, description)),
    actions && h('div', { class: 'page-header__actions' }, actions));
}

/** Clearly labelled placeholder for a section scheduled in a later build phase. */
export function placeholder(title, phase, description = '') {
  return {
    title,
    view: (main) => {
      main.append(pageHeader(title, description), h('section', { class: 'panel' }, h('div', { class: 'panel__body' },
        emptyState({ iconName: 'clock', title: 'Not available yet', text: `This section is built in Phase ${phase} of the project.` }))));
    },
  };
}

/** Settings › Password (all portals). */
export function passwordRoute(ctx) {
  return {
    title: 'Change password',
    view: (main) => {
      main.append(pageHeader('Change password', 'Use at least 8 characters with letters and numbers.'),
        h('section', { class: 'panel panel--narrow' }, h('div', { class: 'panel__body' }, passwordForm({ profile: ctx.profile }))));
    },
  };
}

/**
 * @param {{ role: string, portalLabel: string, nav: object[], defaultPath: string,
 *           routes: (ctx) => object, beforeStart?: (ctx) => Promise<void> }} cfg
 *   beforeStart may render a blocking step (e.g. first-run setup) and resolve when it is done.
 */
export async function startPortal(cfg) {
  const ctx = {};
  const { user, profile } = await requireUser({ role: cfg.role, onChange: (p) => { ctx.profile = p; } });
  Object.assign(ctx, { user, profile });

  document.getElementById('boot')?.remove();
  ctx.shell = mountAppShell({
    portal: cfg.role,
    portalLabel: cfg.portalLabel,
    nav: cfg.nav,
    homeHref: `#${cfg.defaultPath}`,
    user: { displayName: profile.displayName, role: profile.role },
    userMenu: [{ label: 'Change password', href: '#/settings/password', icon: 'key' }],
    onSignOut: () => signOutUser(),
  });
  // Maintenance notice for teachers and pupils (set in Settings › System configuration).
  if (profile.role !== 'admin') {
    getSystem().then((sys) => {
      if (sys?.maintenanceMode) {
        ctx.shell.main.before(h('div', { class: 'maintenance-banner no-print' }, alertBox({ type: 'warning', title: 'Maintenance in progress',
          message: 'The school is updating the system. Some pages may be unavailable for a short time.' })));
      }
    }).catch(() => {});
  }
  // Paused while an exam is open (the exam page sets data-exam-active; Phase 9).
  startIdleTimer({ isPaused: () => document.documentElement.dataset.examActive === 'true' });

  try {
    if (cfg.beforeStart) await cfg.beforeStart(ctx);
  } catch {
    ctx.shell.main.replaceChildren(errorState({ onRetry: () => location.reload() }));
    return ctx;
  }

  ctx.router = createRouter({
    shell: ctx.shell,
    portalName: cfg.portalLabel,
    defaultPath: cfg.defaultPath,
    routes: cfg.routes(ctx),
    notFound: (main) => main.append(pageHeader('Page not found'),
      h('p', {}, 'This page does not exist. ', h('a', { href: `#${cfg.defaultPath}` }, 'Go to the dashboard'), '.')),
  });
  await ctx.router.start();
  return ctx;
}
