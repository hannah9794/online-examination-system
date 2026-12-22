// Shared set-up for end-to-end tests: seeded emulators, static server, Chromium, owner access.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setLogLevel } from 'firebase/firestore';
import { startServer } from '../../scripts/dev-server.mjs';
import { loadPlaywright, routeFirebaseSdk } from './browser.js';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core/axe.min.js');
export const PROJECT = 'demo-bsems';
export const AUTH = 'http://127.0.0.1:9099';
export const PASSWORD = 'Demo-pass-2026';

export async function startE2E({ seed = true } = {}) {
  if (seed) execFileSync(process.execPath, ['scripts/seed-emulator.mjs'], { stdio: 'pipe' });
  setLogLevel('silent');
  const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  const server = await startServer(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await loadPlaywright().chromium.launch();

  /** Database access that bypasses the rules (like the Firebase console). Returns fn's result. */
  async function asOwner(fn) {
    let out;
    await env.withSecurityRulesDisabled(async (ctx) => { out = await fn(ctx.firestore()); });
    return out;
  }
  const read = (path) => asOwner(async (db) => (await getDoc(doc(db, ...path.split('/')))).data());

  async function openContext({ viewport = { width: 1280, height: 800 }, bypassCSP = false } = {}) {
    const context = await browser.newContext({ viewport, bypassCSP, acceptDownloads: true });
    await routeFirebaseSdk(context);
    const page = await context.newPage();
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(e.message));
    return { context, page, problems };
  }

  async function login(page, identifier, password = PASSWORD, path = '/') {
    await page.goto(base + path);
    await page.locator('input[name="identifier"]').fill(identifier);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => u.pathname !== '/');
  }

  /** Signed-in admin page at a given hash route, with the view's heading rendered. */
  async function adminAt(route, heading, opts) {
    const c = await openContext(opts);
    await login(c.page, 'admin@demo.bsems.test');
    await c.page.waitForURL('**/admin/**');
    await c.page.goto(`${base}/admin/#${route}`);
    if (heading) await c.page.locator('main h1', { hasText: heading }).waitFor();
    return c;
  }

  /** Signed-in teacher page (Kojo Mensah unless another email is given). */
  async function teacherAt(route, heading, { email = 'k.mensah@demo.bsems.test', ...opts } = {}) {
    const c = await openContext(opts);
    await login(c.page, email);
    await c.page.waitForURL('**/teacher/**');
    await c.page.goto(`${base}/teacher/#${route}`);
    if (heading) await c.page.locator('main h1', { hasText: heading }).waitFor();
    return c;
  }

  /** Signed-in pupil page (Basic 6 A pupil BS-2026-0007 unless another username is given). */
  async function studentAt(route, heading, { username = 'BS-2026-0007', ...opts } = {}) {
    const c = await openContext(opts);
    await login(c.page, username);
    await c.page.waitForURL('**/student/**');
    await c.page.goto(`${base}/student/#${route}`);
    if (heading) await c.page.locator('main h1', { hasText: heading }).waitFor();
    return c;
  }

  async function close() {
    await browser.close();
    await env.cleanup();
    await new Promise((r) => server.close(r));
  }

  return { env, base, browser, asOwner, read, openContext, login, adminAt, teacherAt, studentAt, close };
}

/** Run code in the page with the app's Firebase modules loaded (auth, db, a = auth SDK, f = Firestore SDK). */
export function inPage(page, body) {
  return page.evaluate(`(async () => {
    const { auth, db } = await import('/js/core/firebase.js');
    const a = await import('/js/core/sdk/auth.js');
    const f = await import('/js/core/sdk/firestore.js');
    const attempt = async (p) => { try { const v = await p; return { ok: true, value: v === undefined ? null : v }; } catch (e) { return { ok: false, code: e.code }; } };
    ${body}
  })()`);
}

export async function axeViolations(page) {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async () => window.axe.run({ exclude: [] }, { resultTypes: ['violations'] }));
  return result.violations
    .filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => `${v.id}: ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
}

/** Row of a data table containing `text`. */
export const row = (page, text) => page.locator('tbody tr', { hasText: text });
