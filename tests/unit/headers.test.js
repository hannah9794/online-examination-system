import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHeadersFile, headersFor, parseCsp } from '../../scripts/lib/netlify-headers.mjs';

const rules = parseHeadersFile(readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8'));
const page = headersFor(rules, '/admin/index.html');
const csp = parseCsp(page.get('Content-Security-Policy') ?? '');

test('every page gets the security headers', () => {
  assert.equal(page.get('X-Frame-Options'), 'DENY');
  assert.equal(page.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(page.get('Referrer-Policy'), 'strict-origin-when-cross-origin');
  assert.ok(page.get('Permissions-Policy')?.includes('camera=()'));
});

test('CSP forbids inline/eval code, plugins and framing', () => {
  const all = [...csp.values()].flat();
  // Inline styles are the one exception (Netlify badge, see below); inline scripts never are.
  for (const d of ['default-src', 'script-src']) assert.ok(!(csp.get(d) ?? []).includes("'unsafe-inline'"), `no unsafe-inline in ${d}`);
  assert.ok(!all.includes("'unsafe-eval'"), 'no unsafe-eval');
  assert.deepEqual(csp.get('object-src'), ["'none'"]);
  assert.deepEqual(csp.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(csp.get('base-uri'), ["'self'"]);
});

// The only inline script allowed is Netlify's free-plan badge, by exact hash (owner decision, Phase 12).
const NETLIFY_BADGE_SCRIPT = "'sha256-BkKP2XO6WOEc3kXOiLr2ZoY83hamalKjPY9xBcbXVuw='";

test('CSP allows only self, the Firebase SDK CDN and the Netlify badge hash for scripts', () => {
  assert.deepEqual(csp.get('script-src'), ["'self'", 'https://www.gstatic.com', NETLIFY_BADGE_SCRIPT]);
  assert.ok(!csp.get('script-src').includes("'unsafe-inline'"));
  // Inline styles are allowed for the badge, whose <style> varies with screen size. A hash here
  // would make browsers ignore 'unsafe-inline' and block the badge's styles again.
  assert.deepEqual(csp.get('style-src'), ["'self'", "'unsafe-inline'"]);
});

test('CSP allows the Firebase Auth and Firestore endpoints', () => {
  for (const host of ['https://firestore.googleapis.com', 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com']) {
    assert.ok(csp.get('connect-src').includes(host), host);
  }
});

test('long caching only for fonts and images; CSS, JS and HTML are always revalidated', () => {
  assert.equal(headersFor(rules, '/assets/fonts/inter-latin-wght.woff2').get('Cache-Control'), 'public, max-age=604800');
  assert.equal(headersFor(rules, '/assets/img/favicon.svg').get('Cache-Control'), 'public, max-age=604800');
  for (const p of ['/assets/css/base.css', '/js/core/session.js', '/index.html', '/admin/index.html']) {
    assert.equal(headersFor(rules, p).get('Cache-Control'), undefined, p);
  }
});

test('HTTPS is enforced and no frames are allowed in or out', () => {
  assert.equal(page.get('Strict-Transport-Security'), 'max-age=31536000');
  assert.equal(csp.get('frame-src'), undefined, 'falls back to default-src: no third-party frames (no pop-up sign-in)');
  assert.ok(csp.has('upgrade-insecure-requests'));
});

test('BSEMS pages themselves contain no inline styles or scripts', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const root = new URL('../../public/', import.meta.url).pathname;
  const files = (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.html'));
  assert.ok(files.length > 5);
  for (const f of files) {
    const html = await readFile(join(root, f), 'utf8');
    assert.ok(!/<style[\s>]/i.test(html), `${f}: no <style> blocks`);
    assert.ok(!/\sstyle\s*=/i.test(html), `${f}: no style="" attributes`);
    assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/i.test(html), `${f}: no inline <script>`);
  }
});
