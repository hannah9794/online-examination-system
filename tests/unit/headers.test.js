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
  assert.ok(!all.includes("'unsafe-inline'"), 'no unsafe-inline');
  assert.ok(!all.includes("'unsafe-eval'"), 'no unsafe-eval');
  assert.deepEqual(csp.get('object-src'), ["'none'"]);
  assert.deepEqual(csp.get('frame-ancestors'), ["'none'"]);
  assert.deepEqual(csp.get('base-uri'), ["'self'"]);
});

// The only inline code allowed is Netlify's free-plan badge, by exact hash (owner decision, Phase 12).
const NETLIFY_BADGE_SCRIPT = "'sha256-BkKP2XO6WOEc3kXOiLr2ZoY83hamalKjPY9xBcbXVuw='";
const NETLIFY_BADGE_STYLE = "'sha256-/iP+tFDSqtGv/xGd1oX7Kj4gA29Glm9fGZVwkDDmXEk='";

test('CSP allows only self, the Firebase SDK CDN and the Netlify badge hash for scripts', () => {
  assert.deepEqual(csp.get('script-src'), ["'self'", 'https://www.gstatic.com', NETLIFY_BADGE_SCRIPT]);
  assert.deepEqual(csp.get('style-src'), ["'self'", NETLIFY_BADGE_STYLE]);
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
