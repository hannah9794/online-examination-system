// Minimal hash router for the portals: "#/users/approvals" → a view.
// Each view renders into the shell's <main>; it may return a cleanup function
// (e.g. to stop Firestore listeners) which runs before the next view is shown.
import { clear } from './dom.js';

/**
 * @param {{ shell: ReturnType<import('../components/app-shell.js').mountAppShell>,
 *           routes: Record<string, { title: string, view: (main: HTMLElement, params: object) => (void|Function|Promise<void|Function>) }>,
 *           defaultPath: string, notFound: (main: HTMLElement) => void, portalName: string }} cfg
 * Route keys may contain ":params", e.g. "/exams/:id"; `nav` (optional) names the sidebar link to highlight.
 */
export function createRouter({ shell, routes, defaultPath, notFound, portalName }) {
  const table = Object.entries(routes).map(([pattern, route]) => {
    const names = [];
    const re = new RegExp(`^${pattern.replace(/:([a-zA-Z]+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
    return { pattern, re, names, route };
  });

  let cleanup = null;
  let first = true;
  let token = 0;

  function match(path) {
    for (const entry of table) {
      const m = entry.re.exec(path);
      if (m) return { entry, params: Object.fromEntries(entry.names.map((n, i) => [n, decodeURIComponent(m[i + 1])])) };
    }
    return null;
  }

  async function show() {
    const path = location.hash.replace(/^#/, '') || defaultPath;
    if (!location.hash) history.replaceState(null, '', `#${defaultPath}`);
    const found = match(path);
    const mine = ++token;
    if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
    cleanup = null;
    clear(shell.main);
    shell.closeDrawer?.();

    const title = found ? found.entry.route.title : 'Page not found';
    shell.setActive(found?.entry.route.nav ?? `#${found ? found.entry.pattern : path}`);
    shell.setTitle(title);
    document.title = `${title} — ${portalName} — BSEMS`;

    if (found) {
      const result = await found.entry.route.view(shell.main, found.params);
      if (mine !== token) { if (typeof result === 'function') result(); return; }
      cleanup = result;
    } else {
      notFound(shell.main);
    }
    // Move focus to the new page heading after in-app navigation (screen readers announce it).
    if (!first) {
      const h1 = shell.main.querySelector('h1');
      if (h1) { h1.setAttribute('tabindex', '-1'); h1.focus(); } else shell.main.focus();
    }
    first = false;
  }

  window.addEventListener('hashchange', show);
  return { start: show, navigate: (path) => { location.hash = path; } };
}
