// Phase 4 acceptance: the shared design system on /styleguide.html.
// Responsive layouts (360/768/1280), keyboard-only operation, axe accessibility checks,
// and a clean console under the production CSP. Screenshots go to test-results/phase4/.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { startServer } from '../../scripts/dev-server.mjs';
import { loadPlaywright, routeFirebaseSdk } from '../helpers/browser.js';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core/axe.min.js');
const SHOTS = new URL('../../test-results/phase4/', import.meta.url).pathname;
const VIEWPORTS = { mobile: { width: 360, height: 780 }, tablet: { width: 768, height: 1024 }, desktop: { width: 1280, height: 900 } };

let server, browser, baseUrl;

before(async () => {
  mkdirSync(SHOTS, { recursive: true });
  server = await startServer(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await loadPlaywright().chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r));
});

async function open(viewport, { path = '/styleguide.html', bypassCSP = false } = {}) {
  const context = await browser.newContext({ viewport, bypassCSP });
  await routeFirebaseSdk(context);
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || /Content Security Policy/i.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(baseUrl + path);
  if (path.startsWith('/styleguide')) await page.waitForSelector('.icon--lg'); // last section rendered
  return { context, page, problems };
}

/** Run axe-core and return serious/critical violations (bypassCSP context needed to inject the script). */
async function axeViolations(page, { exclude = [] } = {}) {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async (exclude) => window.axe.run({ exclude }, { resultTypes: ['violations'] }), exclude);
  return result.violations
    .filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => `${v.id}: ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
}

for (const [name, viewport] of Object.entries(VIEWPORTS)) {
  test(`${name} (${viewport.width}px): no horizontal overflow, correct navigation mode, clean console`, async () => {
    const { context, page, problems } = await open(viewport);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 0, `page overflows horizontally by ${overflow}px`);
    const mode = await page.evaluate(() => {
      const app = document.querySelector('.app');
      const sidebar = document.querySelector('.sidebar');
      return { sidebar: app.dataset.sidebar, drawer: app.dataset.drawer, visible: getComputedStyle(sidebar).visibility, width: sidebar.getBoundingClientRect().width };
    });
    if (name === 'desktop') { assert.equal(mode.sidebar, 'expanded'); assert.equal(Math.round(mode.width), 240); }
    if (name === 'tablet') { assert.equal(mode.sidebar, 'rail'); assert.equal(Math.round(mode.width), 64); }
    if (name === 'mobile') { assert.equal(mode.visible, 'hidden'); assert.equal(mode.drawer, 'closed'); }
    await page.screenshot({ path: `${SHOTS}styleguide-${viewport.width}.png` });
    assert.deepEqual(problems, []);
    await context.close();
  });
}

test('keyboard: skip link, expandable groups and collapsing the sidebar', async () => {
  const { context, page } = await open(VIEWPORTS.desktop);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Skip to main content');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main');

  const academics = page.getByRole('button', { name: 'Academics' });
  await academics.focus();
  assert.equal(await academics.getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Enter');
  assert.equal(await academics.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.getByRole('link', { name: 'Teacher assignments' }).isVisible(), true);
  await page.keyboard.press('Space');
  assert.equal(await academics.getAttribute('aria-expanded'), 'false');

  // Opening a page link marks it current and opens its group.
  await page.evaluate(() => { location.hash = '#/results/grading'; });
  await page.waitForFunction(() => document.querySelector('a[href="#/results/grading"]').getAttribute('aria-current') === 'page');
  assert.equal(await page.getByRole('button', { name: 'Results' }).getAttribute('aria-expanded'), 'true');

  const toggle = page.getByRole('button', { name: 'Collapse navigation' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.querySelector('.app').dataset.sidebar), 'rail');
  assert.equal(await page.getByRole('button', { name: 'Expand navigation' }).count(), 1);
  // Labels stay available to assistive technology in the rail.
  assert.equal(await page.getByRole('button', { name: 'Examinations' }).count(), 1);
  // The choice is remembered.
  await page.reload();
  await page.waitForSelector('.icon--lg');
  assert.equal(await page.evaluate(() => document.querySelector('.app').dataset.sidebar), 'rail');
  await context.close();
});

test('keyboard: mobile drawer opens with focus inside, Escape closes and restores focus', async () => {
  const { context, page } = await open(VIEWPORTS.mobile);
  const toggle = page.getByRole('button', { name: 'Open menu' });
  await toggle.focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.querySelector('.app').dataset.drawer), 'open');
  assert.equal(await page.evaluate(() => !!document.activeElement.closest('.sidebar')), true);
  assert.equal(await page.evaluate(() => document.querySelector('.app__body').inert), true, 'page behind is inert');
  await page.screenshot({ path: `${SHOTS}drawer-360.png` });
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.querySelector('.app').dataset.drawer), 'closed');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Open menu');
  await context.close();
});

test('table: keyboard sorting, search with empty state, filters and pagination', async () => {
  const { context, page } = await open(VIEWPORTS.desktop);
  const summary = page.locator('.pagination [role="status"]');
  assert.equal(await summary.textContent(), 'Showing 1–10 of 47');
  await page.getByRole('button', { name: 'Next' }).click();
  assert.equal(await summary.textContent(), 'Showing 11–20 of 47');
  assert.equal(await page.getByRole('button', { name: 'Previous' }).isEnabled(), true);

  const avg = page.locator('th', { hasText: 'Average' });
  await avg.getByRole('button').focus();
  await page.keyboard.press('Enter');
  assert.equal(await avg.getAttribute('aria-sort'), 'ascending');
  await page.keyboard.press('Enter');
  assert.equal(await avg.getAttribute('aria-sort'), 'descending');
  const first = await page.locator('.data-table tbody tr').first().locator('td.num').textContent();
  assert.equal(first, '98%');

  await page.getByLabel('Search students').fill('zzzz');
  await page.getByText('No students match your search').waitFor();
  assert.equal(await summary.textContent(), 'No results');
  await page.getByLabel('Search students').fill('');
  await page.getByLabel('Status').selectOption('suspended');
  await page.waitForFunction(() => document.querySelector('.pagination [role="status"]').textContent.endsWith('of 9'));
  await page.screenshot({ path: `${SHOTS}table-1280.png` });
  await context.close();
});

test('forms: errors are summarised, linked and focus moves to the first invalid field', async () => {
  const { context, page } = await open(VIEWPORTS.desktop);
  await page.getByRole('button', { name: 'Save class' }).click();
  const name = page.getByLabel('Class name');
  assert.equal(await name.evaluate((el) => el === document.activeElement), true);
  assert.equal(await name.getAttribute('aria-invalid'), 'true');
  const describedBy = await name.getAttribute('aria-describedby');
  const errorText = await page.evaluate((ids) => ids.split(' ').map((id) => document.getElementById(id).textContent).join(' | '), describedBy);
  assert.match(errorText, /Class name is required\./);
  assert.equal(await page.getByRole('alert').filter({ hasText: 'Please correct these 2 fields' }).count(), 1);

  await name.fill('Basic 6 A');
  await page.getByLabel('Level').selectOption('6');
  await page.getByLabel('Temporary password').fill('weak');
  await page.getByRole('button', { name: 'Save class' }).click();
  assert.match(await page.locator('.field__error:not([hidden])').allTextContents().then((t) => t.join(' ')), /at least 8 characters/);
  await page.getByLabel('Temporary password').fill('Fictional1');
  await page.getByRole('button', { name: 'Show password' }).click();
  assert.equal(await page.getByLabel('Temporary password').getAttribute('type'), 'text');
  await page.getByRole('button', { name: 'Save class' }).click();
  await page.getByText('Class saved').waitFor();
  await context.close();
});

test('dialogs: destructive confirm focuses Cancel, Escape closes and focus returns', async () => {
  const { context, page } = await open(VIEWPORTS.desktop);
  const opener = page.getByRole('button', { name: 'Confirm a destructive action' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Suspend this account?' });
  await dialog.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Cancel');
  await page.screenshot({ path: `${SHOTS}dialog-1280.png` });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.equal(await opener.evaluate((el) => el === document.activeElement), true);
  await page.getByText('No changes were made.').waitFor();

  await opener.click();
  await page.getByRole('button', { name: 'Suspend account' }).click();
  await page.getByText(/account would be suspended/).waitFor();
  await context.close();
});

test('toasts: errors use role=alert and persist; others use role=status', async () => {
  const { context, page } = await open(VIEWPORTS.desktop);
  await page.getByRole('button', { name: 'Error toast' }).click();
  await page.getByRole('button', { name: 'Success toast' }).click();
  assert.equal(await page.locator('.toast--error').getAttribute('role'), 'alert');
  assert.equal(await page.locator('.toast--success').getAttribute('role'), 'status');
  await page.getByRole('button', { name: 'Dismiss notification' }).first().click();
  assert.equal(await page.locator('.toast--error').count(), 0);
  await context.close();
});

test('user menu opens from the keyboard and Escape returns focus', async () => {
  const { context, page } = await open(VIEWPORTS.desktop);
  const button = page.getByRole('button', { name: /Account menu/ });
  await button.focus();
  await page.keyboard.press('Enter');
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Profile');
  await page.keyboard.press('Escape');
  assert.equal(await button.getAttribute('aria-expanded'), 'false');
  assert.equal(await button.evaluate((el) => el === document.activeElement), true);
  await context.close();
});

test('student sizing gives larger text and 44px touch targets', async () => {
  const { context, page } = await open(VIEWPORTS.mobile);
  const before = await page.locator('.btn').first().evaluate((el) => el.getBoundingClientRect().height);
  await page.getByRole('button', { name: 'Student sizing' }).click();
  const after = await page.locator('.btn').first().evaluate((el) => el.getBoundingClientRect().height);
  const bodySize = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
  assert.equal(Math.round(before), 36);
  assert.equal(Math.round(after), 44);
  assert.ok(bodySize >= 17, `body text ${bodySize}px`);
  await context.close();
});

const AXE_CASES = [
  ['style guide, desktop', VIEWPORTS.desktop, null],
  ['style guide, mobile', VIEWPORTS.mobile, null],
  ['style guide, mobile with drawer open', VIEWPORTS.mobile, async (p) => p.getByRole('button', { name: 'Open menu' }).click()],
  ['style guide, dialog open', VIEWPORTS.desktop, async (p) => p.getByRole('button', { name: 'Open dialog' }).click()],
  ['style guide, form errors shown', VIEWPORTS.desktop, async (p) => p.getByRole('button', { name: 'Save class' }).click()],
  ['style guide, student sizing', VIEWPORTS.tablet, async (p) => p.getByRole('button', { name: 'Student sizing' }).click()],
];

for (const [label, viewport, setup] of AXE_CASES) {
  test(`axe: no serious or critical accessibility violations — ${label}`, async () => {
    const { context, page } = await open(viewport, { bypassCSP: true });
    if (setup) { await setup(page); await page.waitForTimeout(200); }
    assert.deepEqual(await axeViolations(page), []);
    await context.close();
  });
}

for (const path of ['/', '/404.html']) {
  test(`axe: no serious or critical violations on ${path}`, async () => {
    const { context, page } = await open(VIEWPORTS.mobile, { path, bypassCSP: true });
    assert.deepEqual(await axeViolations(page), []);
    await context.close();
  });
}
