// Shared Playwright helpers for end-to-end tests.
// Uses the Playwright installed on the machine (globally or as a dev dependency).
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);

export function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    throw new Error('Playwright is not installed. Run: npm install --no-save playwright && npx playwright install chromium');
  }
}

/**
 * Serve the Firebase SDK from node_modules instead of www.gstatic.com.
 * The npm "firebase" package ships byte-for-byte the same CDN modules, so tests work offline
 * and in sandboxes that cannot reach the CDN.
 */
export async function routeFirebaseSdk(context) {
  const sdkDir = new URL('../../node_modules/firebase/', import.meta.url);
  await context.route(/^https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z-]+\.js)$/, async (route) => {
    const name = route.request().url().split('/').pop();
    try {
      const body = await readFile(new URL(name, sdkDir));
      await route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body, headers: { 'Access-Control-Allow-Origin': '*' } });
    } catch {
      await route.fulfill({ status: 404, body: 'not found' });
    }
  });
}
