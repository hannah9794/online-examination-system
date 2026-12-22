// Phase 2 acceptance: the static site is served with its security headers and the
// page connects to the local Auth + Firestore emulators. Run with: npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../../scripts/dev-server.mjs';
import { loadPlaywright, routeFirebaseSdk } from '../helpers/browser.js';

let server, browser, baseUrl;

before(async () => {
  server = await startServer(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await loadPlaywright().chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r));
});

async function openPage(path) {
  const context = await browser.newContext();
  await routeFirebaseSdk(context);
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  const response = await page.goto(baseUrl + path);
  return { context, page, response, problems };
}

test('home page is served with the security headers', async () => {
  const { context, response } = await openPage('/');
  const h = response.headers();
  assert.equal(response.status(), 200);
  assert.match(h['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(h['x-frame-options'], 'DENY');
  assert.equal(h['x-content-type-options'], 'nosniff');
  await context.close();
});

test('sign-in page loads without errors and reads the public school details from the emulator', async () => {
  const { context, page, problems } = await openPage('/');
  await page.locator('form input[name="identifier"]').waitFor({ timeout: 20000 });
  const read = await page.evaluate(async () => {
    const { db, USE_EMULATORS } = await import('/js/core/firebase.js');
    const f = await import('/js/core/sdk/firestore.js');
    try {
      const snap = await f.getDocFromServer(f.doc(db, 'settings', 'school'));
      return { ok: true, emulator: USE_EMULATORS, exists: snap.exists() };
    } catch (e) { return { ok: false, code: e.code }; }
  });
  assert.equal(read.ok, true, `public school details readable without signing in (${read.code})`);
  assert.equal(read.emulator, true);
  assert.deepEqual(problems, [], 'no console errors (e.g. CSP violations)');
  await context.close();
});

test('the Auth emulator accepts sign-ups from the app configuration', async () => {
  const { context, page } = await openPage('/');
  const result = await page.evaluate(async () => {
    const { auth } = await import('/js/core/firebase.js');
    const { createUserWithEmailAndPassword, signOut } = await import('/js/core/sdk/auth.js');
    const email = `phase2-${Date.now()}@example.test`;
    const cred = await createUserWithEmailAndPassword(auth, email, 'Fictional-Pass1');
    const out = { uid: cred.user.uid, email: cred.user.email, emulator: auth.emulatorConfig?.port };
    await signOut(auth);
    return out;
  });
  assert.ok(result.uid);
  assert.equal(result.emulator, 9099);
  await context.close();
});

test('unknown paths return the 404 page', async () => {
  const { context, page, response } = await openPage('/does-not-exist');
  assert.equal(response.status(), 404);
  assert.equal(await page.locator('h1').textContent(), 'Page not found');
  await context.close();
});

test('Netlify control files are not served', async () => {
  const { context, response } = await openPage('/_headers');
  assert.equal(response.status(), 404);
  await context.close();
});
