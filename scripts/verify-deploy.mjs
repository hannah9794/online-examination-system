// Checks a deployed BSEMS site (Phase 12 acceptance) without any account or password:
//   - HTTPS, and every security header exactly as written in public/_headers;
//   - caching (fonts and images long, HTML/CSS/JS always revalidated);
//   - the /login redirect, the 404 page, and that _headers/_redirects are not served;
//   - the public Firebase config on the site is filled in and plausible;
//   - every public page loads in a real browser with no console errors and no CSP violations;
//   - each portal sends a signed-out visitor to the sign-in page;
//   - Firebase Auth answers from the live domain: a sign-in with a fictional account that does
//     not exist must come back as "incorrect", proving the API key, CSP and network path work.
//
// Usage:  npm run verify:deploy -- https://<site-name>.netlify.app
//         (behind an HTTPS proxy, run with NODE_USE_ENV_PROXY=1 so Node's fetch uses it)
// Options: --local-sdk  serve the Firebase SDK from node_modules (byte-identical to the CDN),
//                       for networks that block www.gstatic.com.
//          --local      testing this script against the local dev server (http, emulators).
import { readFile } from 'node:fs/promises';
import { parseHeadersFile, headersFor, parseCsp } from './lib/netlify-headers.mjs';
import { configProblems } from './lib/firebase-config-check.mjs';
import { loadPlaywright, routeFirebaseSdk } from '../tests/helpers/browser.js';

const PUBLIC_PAGES = ['/', '/register.html', '/forgot-password.html', '/pending.html', '/change-password.html', '/auth-action.html'];
const PORTALS = ['/admin/', '/teacher/', '/student/', '/student/exam.html'];
const FICTIONAL_EMAIL = 'deploy-check@example.invalid';

/** @returns {Promise<{name: string, ok: boolean, detail?: string}[]>} */
export async function verifyDeployment(baseUrl, { local = false, localSdk = false } = {}) {
  const base = baseUrl.replace(/\/+$/, '');
  const results = [];
  const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail }); return ok; };
  const rules = parseHeadersFile(await readFile(new URL('../public/_headers', import.meta.url), 'utf8'));
  const get = (path, opts) => fetch(base + path, { redirect: 'manual', ...opts });

  // ---- transport and headers
  if (!local) check('Site is served over HTTPS', base.startsWith('https://'), base);
  for (const path of [...PUBLIC_PAGES, '/admin/index.html']) {
    const res = await get(path);
    if (!check(`${path} loads`, res.status === 200, `status ${res.status}`)) continue;
    const want = headersFor(rules, path);
    const wrong = [];
    for (const [k, v] of want) {
      if (k === 'Cache-Control') continue;
      const got = res.headers.get(k);
      if (k === 'Content-Security-Policy') {
        if (local) { if (!got) wrong.push(k); continue; } // the dev server adds the emulator hosts
        const a = parseCsp(v); const b = parseCsp(got ?? '');
        const same = a.size === b.size && [...a].every(([d, s]) => JSON.stringify(s) === JSON.stringify(b.get(d)));
        if (!same) wrong.push(`${k} (got: ${got ?? 'none'})`);
      } else if (k === 'Strict-Transport-Security') {
        if (!local && !/max-age=\d{7,}/.test(got ?? '')) wrong.push(`${k} (got: ${got ?? 'none'})`);
      } else if ((got ?? '').toLowerCase() !== v.toLowerCase()) wrong.push(`${k} (got: ${got ?? 'none'})`);
    }
    check(`${path} has every security header from _headers`, wrong.length === 0, wrong.join('; '));
  }

  // ---- caching
  const font = await get('/assets/fonts/inter-latin-wght.woff2');
  check('Font is cached for a week', /max-age=604800/.test(font.headers.get('cache-control') ?? ''), font.headers.get('cache-control') ?? 'none');
  for (const path of ['/assets/css/components.css', '/js/core/session.js', '/']) {
    const cc = (await get(path)).headers.get('cache-control') ?? '';
    check(`${path} is revalidated on every visit`, !/max-age=[1-9]/.test(cc), cc || 'none');
  }

  // ---- redirects and missing pages
  const login = await get('/login');
  check('/login redirects to the sign-in page', [301, 302].includes(login.status) && new URL(login.headers.get('location') ?? '', base).pathname === '/', `status ${login.status} → ${login.headers.get('location')}`);
  const missing = await get('/no-such-page-' + Date.now());
  check('Unknown addresses show the 404 page', missing.status === 404 && (await missing.text()).includes('Page not found'), `status ${missing.status}`);
  for (const path of ['/_headers', '/_redirects']) {
    check(`${path} is not served`, (await get(path)).status === 404);
  }

  // ---- public Firebase config
  if (!local) {
    const text = await (await get('/js/config/firebase-config.js')).text();
    const mod = await import(`data:text/javascript,${encodeURIComponent(text)}`);
    const problems = configProblems(mod.firebaseConfig);
    check('Firebase config on the site is filled in', problems.length === 0, problems.join(' '));
  }

  // ---- real browser
  // Behind an HTTPS proxy (as in some sandboxes), Chromium must be told about it explicitly.
  const proxy = !local && (process.env.HTTPS_PROXY || process.env.https_proxy);
  const browser = await loadPlaywright().chromium.launch(proxy ? { proxy: { server: proxy } } : {});
  try {
    const context = await browser.newContext();
    if (localSdk) await routeFirebaseSdk(context);
    const page = await context.newPage();
    let errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`));
    });
    // Netlify adds its badge after load, and the badge's inline styles differ with screen size,
    // so every public page is checked at a desktop and a phone size, with time for the badge to appear.
    const SIZES = [['desktop', { width: 1280, height: 720 }], ['phone', { width: 360, height: 740 }]];

    for (const path of PUBLIC_PAGES) {
      for (const [label, size] of SIZES) {
        errors = [];
        await page.setViewportSize(size);
        await page.goto(base + path);
        await page.locator('h1').first().waitFor();
        await page.waitForTimeout(local ? 1500 : 4000); // let the SDK start, the badge load, and late requests finish
        check(`${path} (${label}): no console errors or CSP violations`, errors.length === 0, errors.join(' | '));
        if (label === 'desktop' && !local) {
          const notConfigured = await page.getByText(/not (yet )?(been )?(set up|configured)/i).count();
          check(`${path}: connected to Firebase (not the "not configured" notice)`, notConfigured === 0);
        }
      }
    }
    await page.setViewportSize(SIZES[0][1]);

    for (const path of PORTALS) {
      errors = [];
      await page.goto(base + path);
      await page.waitForURL((u) => u.pathname === '/' && u.searchParams.has('next'), { timeout: 20_000 }).catch(() => {});
      const u = new URL(page.url());
      check(`${path} sends a signed-out visitor to sign in`, u.pathname === '/' && u.searchParams.has('next'), page.url());
      check(`${path}: no console errors or CSP violations`, errors.length === 0, errors.join(' | '));
    }

    // Firebase Auth round trip with a fictional account that cannot exist (.invalid domain).
    errors = [];
    await page.goto(base + '/');
    const authReply = page.waitForResponse((r) => r.url().includes('accounts:signInWithPassword'), { timeout: 20_000 }).catch(() => null);
    await page.locator('input[autocomplete="username"]').fill(FICTIONAL_EMAIL);
    await page.locator('input[autocomplete="current-password"]').fill(`Not-a-real-password-${Date.now()}`);
    await page.getByRole('button', { name: 'Sign in' }).click();
    const reply = await authReply;
    const body = reply ? await reply.text().catch(() => '') : '';
    check('Firebase Auth answers from this domain', reply && reply.status() === 400 && /INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|INVALID_PASSWORD/.test(body),
      reply ? `status ${reply.status()}: ${body.slice(0, 160)}` : 'no reply from Firebase Auth');
    await page.getByText('The username, email or password is incorrect.').waitFor({ timeout: 10_000 }).catch(() => {});
    check('Sign-in page shows the friendly "incorrect" message', await page.getByText('The username, email or password is incorrect.').count() > 0);
    await context.close();
  } finally {
    await browser.close();
  }
  return results;
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const args = process.argv.slice(2);
  const url = args.find((a) => !a.startsWith('--'));
  if (!url) {
    console.error('Usage: npm run verify:deploy -- https://<site-name>.netlify.app [--local-sdk]');
    process.exit(2);
  }
  const results = await verifyDeployment(url, { local: args.includes('--local'), localSdk: args.includes('--local-sdk') });
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok || !r.detail ? '' : `\n      ${r.detail}`}`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed — ${url}`);
  process.exit(failed ? 1 : 0);
}
