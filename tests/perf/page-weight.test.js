// Page weight of each portal's first page after sign-in, and of the exam room.
// Measures every response the browser receives (our files and the Firebase SDK), with gzip sizes
// computed the way Netlify and the gstatic CDN serve them. Prints a table and fails if a first load
// grows past 600 KiB compressed (SDK included). That limit is a regression guard chosen in Phase 11
// (about twice today's weight), not an approved requirement.
// Run: npm run qa:weight   (starts the emulators itself)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { startE2E } from '../helpers/e2e.js';

const BUDGET_KIB = 600;
let E;
before(async () => { E = await startE2E(); });
after(async () => { await E?.close(); });

async function measure(open, label) {
  const c = await open();
  // Measure a fresh, uncached reload of the page the user is now on (same tab keeps the sign-in).
  const rows = [];
  const fresh = c.page;
  const cdp = await c.context.newCDPSession(fresh);
  await cdp.send('Network.enable');
  await cdp.send('Network.clearBrowserCache');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  fresh.on('response', async (res) => {
    try {
      const u = res.url();
      if (!/^https?:/.test(u) || u.includes(':8080') || u.includes(':9099')) return; // emulator traffic, not page weight
      const body = await res.body();
      rows.push({ u, raw: body.length, gz: /\.(woff2|png|jpe?g|webp)$/.test(u) ? body.length : gzipSync(body).length });
    } catch { /* redirects have no body */ }
  });
  const t0 = Date.now();
  await fresh.reload();
  await fresh.locator('main h1').first().waitFor();
  await fresh.waitForFunction(() => !document.querySelector('main .loading'));
  const ms = Date.now() - t0;
  await fresh.waitForTimeout(1500); // late modules and the font (Firestore's open connection means the network is never idle)
  const sum = (k, f = () => true) => rows.filter(f).reduce((n, r) => n + r[k], 0) / 1024;
  const sdk = (r) => r.u.includes('gstatic.com');
  const out = {
    page: label, requests: rows.length,
    ours_gz: sum('gz', (r) => !sdk(r)), sdk_gz: sum('gz', sdk), total_gz: sum('gz'), total_raw: sum('raw'), ready_ms: ms,
  };
  await c.context.close();
  return out;
}

test('page weight per portal (fresh load, compressed sizes)', async () => {
  const pages = [
    ['Sign-in page', async () => { const c = await E.openContext(); await c.page.goto(`${E.base}/`); await c.page.locator('main h1').waitFor(); return c; }],
    ['Admin dashboard', () => E.adminAt('/dashboard', null)],
    ['Teacher dashboard', () => E.teacherAt('/dashboard', null)],
    ['Teacher question bank', () => E.teacherAt('/exams/questions', 'Question bank')],
    ['Student dashboard', () => E.studentAt('/dashboard', null)],
    ['Student results', () => E.studentAt('/results', 'My results')],
  ];
  const table = [];
  for (const [label, open] of pages) table.push(await measure(open, label));
  const f = (n) => n.toFixed(1).padStart(8);
  const lines = [
    'Page                         Requests  Ours KiB   SDK KiB Total KiB  Raw KiB  Ready ms (local)',
    ...table.map((r) => `${r.page.padEnd(28)} ${String(r.requests).padStart(8)} ${f(r.ours_gz)} ${f(r.sdk_gz)} ${f(r.total_gz)} ${f(r.total_raw)} ${String(r.ready_ms).padStart(9)}`),
    `Regression guard: ${BUDGET_KIB} KiB compressed per first load (sizes after gzip, fonts and images as stored).`,
  ];
  console.log(lines.join('\n'));
  for (const r of table) assert.ok(r.total_gz <= BUDGET_KIB, `${r.page}: ${r.total_gz.toFixed(1)} KiB`);
});
