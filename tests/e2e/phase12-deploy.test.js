// Phase 12: the deployment checker itself is tested against the local server (same _headers,
// same pages) so that it can be trusted when it is pointed at the live Netlify site.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startE2E } from '../helpers/e2e.js';
import { verifyDeployment } from '../../scripts/verify-deploy.mjs';

let E;
before(async () => { E = await startE2E(); });
after(async () => { await E?.close(); });

test('verify:deploy passes every check on a correctly served site', async () => {
  const results = await verifyDeployment(E.base, { local: true, localSdk: true });
  const failed = results.filter((r) => !r.ok);
  assert.deepEqual(failed, []);
  assert.ok(results.length >= 30, `${results.length} checks`);
  for (const name of ['Firebase Auth answers from this domain', '/admin/ sends a signed-out visitor to sign in', 'Font is cached for a week']) {
    assert.ok(results.some((r) => r.name === name), name);
  }
});

test('verify:deploy reports a missing security header and stale-cached CSS', async () => {
  const { createServer, request } = await import('node:http');
  const upstream = new URL(E.base);
  // A misconfigured host: drops X-Frame-Options and caches CSS for a year.
  const bad = createServer((req, res) => {
    const up = request({ host: upstream.hostname, port: upstream.port, path: req.url, method: req.method, headers: req.headers }, (r) => {
      const headers = { ...r.headers };
      delete headers['x-frame-options'];
      if (req.url.endsWith('.css')) headers['cache-control'] = 'public, max-age=31536000';
      res.writeHead(r.statusCode, headers);
      r.pipe(res);
    });
    req.pipe(up);
  });
  await new Promise((r) => bad.listen(0, '127.0.0.1', r));
  try {
    const results = await verifyDeployment(`http://127.0.0.1:${bad.address().port}`, { local: true, localSdk: true });
    const failed = results.filter((r) => !r.ok);
    assert.ok(failed.some((r) => r.name === '/ has every security header from _headers' && r.detail.includes('X-Frame-Options')), JSON.stringify(failed));
    assert.ok(failed.some((r) => r.name === '/assets/css/components.css is revalidated on every visit'));
  } finally {
    bad.close();
  }
});
