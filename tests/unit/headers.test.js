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

test('CSP allows only self plus the Firebase SDK CDN for scripts', () => {
  assert.deepEqual(csp.get('script-src'), ["'self'", 'https://www.gstatic.com']);
  assert.deepEqual(csp.get('style-src'), ["'self'"]);
});

test('CSP allows the Firebase Auth and Firestore endpoints', () => {
  for (const host of ['https://firestore.googleapis.com', 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com']) {
    assert.ok(csp.get('connect-src').includes(host), host);
  }
});

test('asset caching applies only under /assets/', () => {
  assert.equal(headersFor(rules, '/assets/css/base.css').get('Cache-Control'), 'public, max-age=604800');
  assert.equal(headersFor(rules, '/index.html').get('Cache-Control'), undefined);
});
