// Phase 5 acceptance: authentication flows in a real browser against the Auth and Firestore
// emulators with the real Security Rules. All accounts and data are fictional.
// Run with: npm run test:e2e
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, Timestamp, setLogLevel,
} from 'firebase/firestore';
import { startServer } from '../../scripts/dev-server.mjs';
import { loadPlaywright, routeFirebaseSdk } from '../helpers/browser.js';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core/axe.min.js');
const PROJECT = 'demo-bsems';
const AUTH = 'http://127.0.0.1:9099';
const PASSWORD = 'Demo-pass-2026';

let server, browser, base, env;

before(async () => {
  execFileSync(process.execPath, ['scripts/seed-emulator.mjs'], { stdio: 'pipe' });
  setLogLevel('silent');
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: 8080 } });
  server = await startServer(0);
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await loadPlaywright().chromium.launch();
});

after(async () => {
  await browser?.close();
  await env?.cleanup();
  await new Promise((r) => server?.close(r));
});

// ------------------------------------------------------------------ helpers

/** Direct database access for arranging and checking state (bypasses rules, like the console). */
async function asOwner(fn) {
  let out;
  await env.withSecurityRulesDisabled(async (ctx) => { out = await fn(ctx.firestore()); });
  return out;
}
const read = (path) => asOwner(async (db) => (await getDoc(doc(db, ...path.split('/')))).data());

/** New isolated browser profile. `problems` collects console errors (CSP violations included). */
async function openContext({ viewport = { width: 1280, height: 800 }, bypassCSP = false } = {}) {
  const context = await browser.newContext({ viewport, bypassCSP });
  await routeFirebaseSdk(context);
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  return { context, page, problems };
}

async function fillLogin(page, identifier, password = PASSWORD) {
  await page.locator('input[name="identifier"]').fill(identifier);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function login(page, identifier, password = PASSWORD, path = '/') {
  await page.goto(base + path);
  await fillLogin(page, identifier, password);
}

/** Latest out-of-band code (email link) the Auth emulator generated for `email`. */
async function oobCode(email, requestType) {
  const res = await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`);
  const { oobCodes } = await res.json();
  const mine = oobCodes.filter((c) => c.email === email && c.requestType === requestType);
  return mine.at(-1)?.oobCode ?? null;
}

async function createAuthAccount(uid, email, password = PASSWORD) {
  const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: uid, email, password, emailVerified: true }),
  });
  assert.ok(res.ok, await res.text());
}

/** Run code in the page with the app's Firebase modules; returns { ok, code? , value? } per step. */
async function inPage(page, body) {
  return page.evaluate(`(async () => {
    const { auth, db } = await import('/js/core/firebase.js');
    const a = await import('/js/core/sdk/auth.js');
    const f = await import('/js/core/sdk/firestore.js');
    const attempt = async (p) => { try { const v = await p; return { ok: true, value: v === undefined ? null : v }; } catch (e) { return { ok: false, code: e.code }; } };
    ${body}
  })()`);
}

async function axeViolations(page) {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async () => window.axe.run({ exclude: [] }, { resultTypes: ['violations'] }));
  return result.violations
    .filter((v) => ['serious', 'critical'].includes(v.impact))
    .map((v) => `${v.id}: ${v.help} — ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`);
}

// ------------------------------------------------------------------ sign-in and guards

test('sign-in page shows the school name; a wrong password gets a generic message', async () => {
  const { context, page, problems } = await openContext();
  await page.goto(base + '/');
  await page.locator('[data-school-name]', { hasText: 'Demo Basic School (fictional)' }).waitFor();
  await fillLogin(page, 'k.mensah@demo.bsems.test', 'Wrong-pass-1');
  const alert = page.getByRole('alert');
  await alert.waitFor();
  assert.match(await alert.textContent(), /username, email or password is incorrect/);
  assert.equal(await page.locator('input[name="password"]').inputValue(), '', 'password cleared after a failure');

  // Unknown account → the same message (no account enumeration).
  await fillLogin(page, 'nobody@demo.bsems.test', 'Wrong-pass-1');
  await page.getByRole('alert').filter({ hasText: 'incorrect' }).waitFor();
  assert.match(page.url(), /\/$/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('each role is redirected to its own portal; a pupil signs in with a username', async () => {
  for (const [id, path, heading] of [
    ['admin@demo.bsems.test', '/admin/', /^Dashboard$/],
    ['k.mensah@demo.bsems.test', '/teacher/', /^Dashboard$/],
    ['BS-2026-0007', '/student/', /^Hello, \w+!$/], // the pupil dashboard greets by first name
  ]) {
    const { context, page, problems } = await openContext();
    await login(page, id);
    await page.waitForURL(`**${path}#/dashboard`);
    assert.match(await page.locator('main h1').textContent(), heading);
    assert.deepEqual(problems, [], id);
    await context.close();
  }
});

test('portal guards: signed-out users go to sign-in and come back; wrong roles go to their own portal; ?next cannot leave the site', async () => {
  const { context, page } = await openContext();
  await page.goto(base + '/admin/#/users/approvals');
  await page.waitForURL(/\/\?next=/);
  assert.equal(new URL(page.url()).searchParams.get('next'), '/admin/#/users/approvals');
  await page.getByText('Please sign in to continue.').waitFor();
  await fillLogin(page, 'admin@demo.bsems.test');
  await page.waitForURL('**/admin/#/users/approvals');
  await page.locator('main h1', { hasText: 'Account approvals' }).waitFor();
  await context.close();

  const t = await openContext();
  await login(t.page, 'k.mensah@demo.bsems.test');
  await t.page.waitForURL('**/teacher/#/dashboard');
  await t.page.goto(base + '/admin/#/users/approvals');
  await t.page.waitForURL('**/teacher/#/dashboard');
  await t.page.goto(base + '/student/');
  await t.page.waitForURL('**/teacher/#/dashboard');
  await t.context.close();

  for (const evil of ['//evil.example/', 'https://evil.example/admin/', '/\\evil.example']) {
    const e = await openContext();
    await login(e.page, 'admin@demo.bsems.test', PASSWORD, `/?next=${encodeURIComponent(evil)}`);
    await e.page.waitForURL('**/admin/#/dashboard');
    assert.equal(new URL(e.page.url()).origin, base, evil);
    await e.context.close();
  }
});

test('sign-out clears the session, and Back does not reopen the portal', async () => {
  const { context, page } = await openContext();
  await login(page, 'a.owusu@demo.bsems.test');
  await page.waitForURL('**/teacher/#/dashboard');
  await page.goto(base + '/teacher/#/settings/password'); // a real history entry to go Back to
  await page.locator('main h1', { hasText: 'Change password' }).waitFor();
  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await page.waitForURL('**/?reason=signed-out');
  await page.getByText('You have signed out.').waitFor();
  const state = await inPage(page, 'return { user: auth.currentUser, session: sessionStorage.length };');
  assert.deepEqual(state, { user: null, session: 0 });
  await page.goBack();
  await page.waitForURL(/\/\?next=/); // the portal page re-checks and sends the visitor to sign in
  await context.close();
});

// ------------------------------------------------------------------ registration → approval

test('register → verification email → pending → admin approves in the UI → the user lands in the teacher portal', async () => {
  const email = 'efua.teacher@demo.bsems.test';
  const user = await openContext();
  await user.page.goto(base + '/register.html');
  await user.page.locator('input[name="displayName"]').fill('Efua Demo-Teacher');
  await user.page.locator('input[name="email"]').fill(email);
  await user.page.locator('select[name="requestedRole"]').selectOption('teacher');
  await user.page.locator('input[name="password"]').fill('Fictional-pass-1');
  await user.page.locator('input[name="confirm"]').fill('Fictional-pass-1');
  await user.page.getByRole('button', { name: 'Request account' }).click();
  await user.page.locator('h1', { hasText: 'Request received' }).waitFor();

  const profile = await read(`users/${await inPage(user.page, 'return auth.currentUser.uid;')}`);
  assert.equal(profile.status, 'pending');
  assert.equal(profile.role, null);
  assert.equal(profile.requestedRole, 'teacher');
  const verifyCode = await oobCode(email, 'VERIFY_EMAIL');
  assert.ok(verifyCode, 'verification email generated');

  await user.page.getByRole('link', { name: 'View account status' }).click();
  await user.page.waitForURL('**/pending.html');
  await user.page.getByText('Your account is awaiting approval').waitFor();
  await user.page.getByText('Please confirm your email address').waitFor();

  // The emailed link opens auth-action.html (custom action URL).
  const v = await user.context.newPage();
  await v.goto(`${base}/auth-action.html?mode=verifyEmail&oobCode=${encodeURIComponent(verifyCode)}`);
  await v.locator('h1', { hasText: 'Email verified' }).waitFor();
  assert.equal(new URL(v.url()).search, '', 'one-time code removed from the address bar');
  await v.close();

  // Admin approves while the user watches the status page.
  const admin = await openContext();
  await login(admin.page, 'admin@demo.bsems.test', PASSWORD, `/?next=${encodeURIComponent('/admin/#/users/approvals')}`);
  await admin.page.waitForURL('**/admin/#/users/approvals');
  await admin.page.getByRole('button', { name: 'Approve Efua Demo-Teacher' }).click();
  const dialog = admin.page.getByRole('dialog');
  assert.equal(await dialog.locator('select[name="role"]').inputValue(), 'teacher');
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await admin.page.getByText('Account approved').waitFor();

  await user.page.waitForURL('**/teacher/#/dashboard', { timeout: 15000 });
  const approved = await read(`users/${await inPage(user.page, 'return auth.currentUser.uid;')}`);
  assert.equal(approved.role, 'teacher');
  assert.equal(approved.status, 'active');
  assert.equal(approved.approvedBy, 'demo-admin');
  const audit = await read(`auditLogs/${approved.lastAuditId}`);
  assert.equal(audit.action, 'user.approve');
  assert.equal(audit.actorUid, 'demo-admin');
  await user.context.close();
  await admin.context.close();
});

test('a pupil’s request is approved by linking it to a student record', async () => {
  await createAuthAccount('jhs-pupil', 'jhs.pupil@demo.bsems.test');
  await asOwner(async (db) => {
    const now = Timestamp.now();
    await setDoc(doc(db, 'users/jhs-pupil'), { displayName: 'Kwesi Demo-Pupil', searchName: 'kwesi demo-pupil', email: 'jhs.pupil@demo.bsems.test', requestedRole: 'student', role: null, status: 'pending', createdAt: now, updatedAt: now });
    await setDoc(doc(db, 'students/BS-2026-0099'), { firstName: 'Kwesi', lastName: 'Demo-Pupil', otherNames: null, searchName: 'demo-pupil kwesi', gender: 'M', dateOfBirth: null, admissionNo: 'BS-2026-0099', currentClassId: 'b9a', currentYearId: 'y2026', authUid: null, guardianName: null, guardianPhone: null, status: 'active', createdAt: now, updatedAt: now });
  });
  const admin = await openContext();
  await login(admin.page, 'admin@demo.bsems.test', PASSWORD, `/?next=${encodeURIComponent('/admin/#/users/approvals')}`);
  await admin.page.getByRole('button', { name: 'Approve Kwesi Demo-Pupil' }).click();
  const dialog = admin.page.getByRole('dialog');
  await dialog.locator('option[value="BS-2026-0099"]').waitFor({ state: 'attached' });
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await dialog.getByText('Choose the student record to link.').waitFor(); // required for pupils
  await dialog.locator('select[name="studentId"]').selectOption('BS-2026-0099');
  await dialog.getByRole('button', { name: 'Approve', exact: true }).click();
  await admin.page.getByText('Account approved').waitFor();
  const user = await read('users/jhs-pupil');
  assert.deepEqual([user.role, user.status, user.studentId, user.classId], ['student', 'active', 'BS-2026-0099', 'b9a']);
  assert.equal((await read('students/BS-2026-0099')).authUid, 'jhs-pupil');
  await admin.context.close();

  const pupil = await openContext({ viewport: { width: 390, height: 800 } });
  await login(pupil.page, 'jhs.pupil@demo.bsems.test');
  await pupil.page.waitForURL('**/student/#/dashboard');
  await pupil.context.close();
});

test('declining a request shows the reason on the person’s status page', async () => {
  await createAuthAccount('declined-user', 'declined@demo.bsems.test');
  await asOwner(async (db) => {
    const now = Timestamp.now();
    await setDoc(doc(db, 'users/declined-user'), { displayName: 'Declined Demo', searchName: 'declined demo', email: 'declined@demo.bsems.test', requestedRole: 'teacher', role: null, status: 'pending', createdAt: now, updatedAt: now });
  });
  const admin = await openContext();
  await login(admin.page, 'admin@demo.bsems.test', PASSWORD, `/?next=${encodeURIComponent('/admin/#/users/approvals')}`);
  await admin.page.getByRole('button', { name: 'Decline Declined Demo' }).click();
  const dialog = admin.page.getByRole('dialog');
  await dialog.locator('textarea[name="reason"]').fill('Not a member of staff at this school.');
  await dialog.getByRole('button', { name: 'Decline request' }).click();
  await admin.page.getByRole('button', { name: 'Decline Declined Demo' }).waitFor({ state: 'detached' });
  await admin.context.close();

  const u = await openContext();
  await login(u.page, 'declined@demo.bsems.test');
  await u.page.waitForURL('**/pending.html');
  await u.page.getByText('Your account request was not approved').waitFor();
  await u.page.getByText('Not a member of staff at this school.').waitFor();
  await u.context.close();
});

// ------------------------------------------------------------------ rules protect roles and status

test('users cannot give themselves a role or activate themselves (rules reject it)', async () => {
  const { context, page } = await openContext();
  await page.goto(base + '/register.html');
  const r = await inPage(page, `
    const cred = await a.createUserWithEmailAndPassword(auth, 'escalate@demo.bsems.test', 'Fictional-pass-1');
    const uid = cred.user.uid;
    const ref = f.doc(db, 'users', uid);
    const base = { displayName: 'Escalation Test', searchName: 'escalation test', email: 'escalate@demo.bsems.test', requestedRole: 'teacher', createdAt: f.serverTimestamp(), updatedAt: f.serverTimestamp() };
    const asAdmin = await attempt(f.setDoc(ref, { ...base, role: 'admin', status: 'active' }));
    const asActive = await attempt(f.setDoc(ref, { ...base, role: null, status: 'active' }));
    const pending = await attempt(f.setDoc(ref, { ...base, role: null, status: 'pending' }));
    const promote = await attempt(f.updateDoc(ref, { role: 'admin', updatedAt: f.serverTimestamp() }));
    const activate = await attempt(f.updateDoc(ref, { status: 'active', updatedAt: f.serverTimestamp() }));
    const other = await attempt(f.setDoc(f.doc(db, 'users', 'someone-else'), { ...base, role: null, status: 'pending' }));
    // A forged audit entry in the same batch does not help: only active admins may change roles.
    const batch = f.writeBatch(db);
    const log = f.doc(f.collection(db, 'auditLogs'));
    batch.set(log, { actorUid: uid, actorRole: null, action: 'user.approve', targetType: 'users', targetId: uid, summary: null, at: f.serverTimestamp() });
    batch.update(ref, { role: 'admin', status: 'active', lastAuditId: log.id, updatedAt: f.serverTimestamp() });
    const forged = await attempt(batch.commit());
    const school = await attempt(f.getDocFromServer(f.doc(db, 'classes', 'b6a')));
    return { asAdmin, asActive, pending, promote, activate, other, forged, school };
  `);
  assert.equal(r.asAdmin.code, 'permission-denied');
  assert.equal(r.asActive.code, 'permission-denied');
  assert.equal(r.pending.ok, true, 'a pending request is allowed');
  assert.equal(r.promote.code, 'permission-denied');
  assert.equal(r.activate.code, 'permission-denied');
  assert.equal(r.other.code, 'permission-denied');
  assert.equal(r.forged.code, 'permission-denied');
  assert.equal(r.school.code, 'permission-denied', 'pending users read no school data');
  await context.close();
});

test('an administrator cannot change their own role or status', async () => {
  const { context, page } = await openContext();
  await login(page, 'admin@demo.bsems.test');
  await page.waitForURL('**/admin/#/dashboard');
  const r = await inPage(page, `
    const users = await import('/js/services/users.js');
    const viaService = await attempt(users.setUserStatus({ id: 'demo-admin', role: 'admin' }, { id: 'demo-admin', displayName: 'Self' }, 'suspended'));
    const batch = f.writeBatch(db);
    const log = f.doc(f.collection(db, 'auditLogs'));
    batch.set(log, { actorUid: 'demo-admin', actorRole: 'admin', action: 'user.suspend', targetType: 'users', targetId: 'demo-admin', summary: null, at: f.serverTimestamp() });
    batch.update(f.doc(db, 'users', 'demo-admin'), { status: 'suspended', lastAuditId: log.id, updatedAt: f.serverTimestamp() });
    const direct = await attempt(batch.commit());
    return { viaService: viaService.ok, direct };
  `);
  assert.equal(r.viaService, false);
  assert.equal(r.direct.code, 'permission-denied');
  await context.close();
});

// ------------------------------------------------------------------ suspension

test('suspension locks a signed-in user out immediately, and reactivation lets them back in', async () => {
  const teacher = await openContext();
  await login(teacher.page, 'y.asare@demo.bsems.test');
  await teacher.page.waitForURL('**/teacher/#/dashboard');

  const admin = await openContext();
  await login(admin.page, 'admin@demo.bsems.test');
  await admin.page.waitForURL('**/admin/#/dashboard');
  const suspend = await inPage(admin.page, `
    const users = await import('/js/services/users.js');
    return attempt(users.setUserStatus({ id: 'demo-admin', role: 'admin' }, { id: 'demo-teacher-3', displayName: 'Yaw Asare' }, 'suspended', 'Fictional test suspension'));
  `);
  assert.equal(suspend.ok, true, suspend.code);

  // The open portal reacts live.
  await teacher.page.waitForURL('**/pending.html', { timeout: 15000 });
  await teacher.page.getByText('Your account is suspended', { exact: true }).waitFor();
  await teacher.page.getByText('Fictional test suspension').waitFor();
  const blocked = await inPage(teacher.page, `return attempt(f.getDocFromServer(f.doc(db, 'classes', 'b9a')));`);
  assert.equal(blocked.code, 'permission-denied', 'rules deny data to suspended users');

  // A fresh sign-in also ends on the status page, even when asking for the portal.
  const fresh = await openContext();
  await login(fresh.page, 'y.asare@demo.bsems.test', PASSWORD, `/?next=${encodeURIComponent('/teacher/')}`);
  await fresh.page.waitForURL('**/pending.html');
  await fresh.page.goto(base + '/teacher/');
  await fresh.page.waitForURL('**/pending.html');
  await fresh.context.close();

  const audit = await asOwner(async (db) => (await getDocs(query(collection(db, 'auditLogs'), where('targetId', '==', 'demo-teacher-3')))).docs.map((d) => d.data().action));
  assert.ok(audit.includes('user.suspend'));

  await inPage(admin.page, `
    const users = await import('/js/services/users.js');
    await users.setUserStatus({ id: 'demo-admin', role: 'admin' }, { id: 'demo-teacher-3', displayName: 'Yaw Asare' }, 'active');
  `);
  await teacher.page.waitForURL('**/teacher/#/dashboard', { timeout: 15000 });
  await teacher.context.close();
  await admin.context.close();
});

// ------------------------------------------------------------------ passwords

test('forgot password → emailed link → new password works and the old one no longer does', async () => {
  const email = 'a.owusu@demo.bsems.test';
  const { context, page } = await openContext();
  await page.goto(base + '/forgot-password.html');
  await page.locator('input[name="email"]').fill(email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await page.locator('h1', { hasText: 'Check your email' }).waitFor();

  const code = await oobCode(email, 'PASSWORD_RESET');
  assert.ok(code, 'reset email generated');
  await page.goto(`${base}/auth-action.html?mode=resetPassword&oobCode=${encodeURIComponent(code)}`);
  await page.getByText(email).waitFor();
  await page.locator('input[name="password"]').fill('Changed-pass-2027');
  await page.locator('input[name="confirm"]').fill('Changed-pass-2027');
  await page.getByRole('button', { name: 'Change password' }).click();
  await page.waitForURL('**/?reason=password-reset');
  await page.getByText('Your password has been changed.').waitFor();

  // The same link cannot be used twice.
  await page.goto(`${base}/auth-action.html?mode=resetPassword&oobCode=${encodeURIComponent(code)}`);
  await page.getByText(/invalid or has already been used|has expired/).waitFor();

  await login(page, email, PASSWORD);
  await page.getByRole('alert').filter({ hasText: 'incorrect' }).waitFor();
  await fillLogin(page, email, 'Changed-pass-2027');
  await page.waitForURL('**/teacher/#/dashboard');
  await context.close();
});

test('forgot password: unknown emails get the same reply; pupil usernames are sent to their teacher', async () => {
  const { context, page } = await openContext();
  await page.goto(base + '/forgot-password.html');
  await page.locator('input[name="email"]').fill('nobody@demo.bsems.test');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await page.locator('h1', { hasText: 'Check your email' }).waitFor();

  await page.goto(base + '/forgot-password.html');
  await page.locator('input[name="email"]').fill('BS-2026-0003');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await page.getByText('Ask your teacher or the school administrator').waitFor();
  assert.equal(await oobCode('bs-2026-0003@students.bsems.invalid', 'PASSWORD_RESET'), null, 'no email for username accounts');
  await context.close();
});

test('an account with a temporary password must change it before using the portal', async () => {
  await asOwner((db) => updateDoc(doc(db, 'users/demo-student-8'), { mustChangePassword: true }));
  const { context, page } = await openContext({ viewport: { width: 360, height: 740 } });
  await login(page, 'BS-2026-0008');
  await page.waitForURL('**/change-password.html');
  await page.goto(base + '/student/');
  await page.waitForURL('**/change-password.html');

  await page.locator('input[name="current"]').fill('Wrong-pass-1');
  await page.locator('input[name="next"]').fill('Pupil-pass-2027');
  await page.locator('input[name="confirm"]').fill('Pupil-pass-2027');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await page.getByText('Your current password is incorrect.').waitFor();

  await page.locator('input[name="current"]').fill(PASSWORD);
  await page.locator('input[name="next"]').fill('Pupil-pass-2027');
  await page.locator('input[name="confirm"]').fill('Pupil-pass-2027');
  await page.getByRole('button', { name: 'Save new password' }).click();
  await page.waitForURL('**/student/#/dashboard');
  assert.equal((await read('users/demo-student-8')).mustChangePassword, false);
  await context.close();

  const again = await openContext();
  await login(again.page, 'bs-2026-0008', 'Pupil-pass-2027');
  await again.page.waitForURL('**/student/#/dashboard');
  await again.context.close();
});

test('Settings › Password changes the password from inside a portal', async () => {
  const { context, page } = await openContext();
  await login(page, 'BS-2026-0009');
  await page.waitForURL('**/student/#/dashboard');
  await page.goto(base + '/student/#/settings/password');
  await page.locator('main h1', { hasText: 'Change password' }).waitFor();
  await page.locator('input[name="current"]').fill(PASSWORD);
  await page.locator('input[name="next"]').fill(PASSWORD);
  await page.locator('input[name="confirm"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await page.getByText('Choose a password different from your current one.').first().waitFor();
  await page.locator('input[name="next"]').fill('Pupil-pass-2028');
  await page.locator('input[name="confirm"]').fill('Pupil-pass-2028');
  await page.getByRole('button', { name: 'Change password' }).click();
  await page.getByText('Your password has been changed.').waitFor();
  await context.close();
});

// ------------------------------------------------------------------ first-run setup and registration switch

test('first-run setup: an admin without settings completes the wizard (audited, bootstrapLocked)', async () => {
  await asOwner(async (db) => {
    await deleteDoc(doc(db, 'settings/system'));
    await deleteDoc(doc(db, 'settings/school'));
    await deleteDoc(doc(db, 'gradingSchemes/jhs-example'));
    await updateDoc(doc(db, 'gradingSchemes/primary-example'), { name: 'Edited by the school' });
  });
  const { context, page, problems } = await openContext();
  await login(page, 'admin@demo.bsems.test');
  await page.waitForURL('**/admin/**');
  await page.locator('main h1', { hasText: 'First-run setup' }).waitFor();
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await page.getByText('School name is required.').first().waitFor();
  await page.locator('input[name="name"]').fill('Demo Setup School (fictional)');
  await page.locator('select[name="region"]').selectOption('Central');
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await page.locator('main h1', { hasText: 'Dashboard' }).waitFor();

  const system = await read('settings/system');
  const school = await read('settings/school');
  assert.equal(system.bootstrapLocked, true);
  assert.equal(system.allowSelfRegistration, true);
  assert.equal(system.autosaveSeconds, 15);
  assert.equal(school.name, 'Demo Setup School (fictional)');
  assert.equal(school.region, 'Central');
  assert.equal((await read('gradingSchemes/jhs-example')).isDefault, true, 'missing example scheme created');
  assert.equal((await read('gradingSchemes/primary-example')).name, 'Edited by the school', 'existing scheme not overwritten');
  const logs = await asOwner(async (db) => (await getDocs(query(collection(db, 'auditLogs'), where('action', '==', 'settings.bootstrap')))).docs.map((d) => d.data().targetId).sort());
  assert.deepEqual(logs, ['school', 'system']);
  assert.deepEqual(problems, []);

  // Reloading does not show the wizard again.
  await page.reload();
  await page.locator('main h1', { hasText: 'Dashboard' }).waitFor();
  await context.close();

  // A teacher cannot run the setup (rules), even by calling the service directly.
  const t = await openContext();
  await login(t.page, 'k.mensah@demo.bsems.test');
  await t.page.waitForURL('**/teacher/**');
  const r = await inPage(t.page, `
    const s = await import('/js/services/settings.js');
    return attempt(s.bootstrapSystem({ id: 'demo-teacher-1', role: 'teacher' }, { school: { name: 'Hijacked' } }));
  `);
  assert.equal(r.code, 'permission-denied');
  await t.context.close();
});

test('when account requests are closed, registration is refused and no login is left behind', async () => {
  await asOwner((db) => updateDoc(doc(db, 'settings/system'), { allowSelfRegistration: false }));
  const { context, page } = await openContext();
  await page.goto(base + '/register.html');
  await page.locator('input[name="displayName"]').fill('Closed Demo');
  await page.locator('input[name="email"]').fill('closed@demo.bsems.test');
  await page.locator('select[name="requestedRole"]').selectOption('teacher');
  await page.locator('input[name="password"]').fill('Fictional-pass-1');
  await page.locator('input[name="confirm"]').fill('Fictional-pass-1');
  await page.getByRole('button', { name: 'Request account' }).click();
  await page.getByText('Account requests are closed at the moment.').waitFor();
  assert.equal(await inPage(page, 'return auth.currentUser;'), null);

  await login(page, 'closed@demo.bsems.test', 'Fictional-pass-1');
  await page.getByRole('alert').filter({ hasText: 'incorrect' }).waitFor();
  await asOwner((db) => updateDoc(doc(db, 'settings/system'), { allowSelfRegistration: true }));
  await context.close();
});

test('invalid or unknown email links show a clear error', async () => {
  const { context, page } = await openContext();
  await page.goto(`${base}/auth-action.html?mode=resetPassword&oobCode=not-a-real-code`);
  await page.locator('h1', { hasText: 'Link not valid' }).waitFor();
  await page.goto(`${base}/auth-action.html?mode=somethingElse&oobCode=x`);
  await page.locator('h1', { hasText: 'Link not valid' }).waitFor();
  await context.close();
});

// ------------------------------------------------------------------ accessibility

const AXE_PAGES = [
  ['sign-in', null, '/', 'form input[name="identifier"]'],
  ['register', null, '/register.html', 'form input[name="email"]'],
  ['forgot password', null, '/forgot-password.html', 'form input[name="email"]'],
  ['account status (pending)', 'pending@demo.bsems.test', '/pending.html', 'text=awaiting approval'],
  ['admin approvals', 'admin@demo.bsems.test', '/admin/#/users/approvals', 'main h1'],
  ['student password settings (mobile)', 'BS-2026-0010', '/student/#/settings/password', 'form input[name="current"]'],
];

for (const [label, who, path, ready] of AXE_PAGES) {
  test(`axe: no serious or critical violations — ${label}`, async () => {
    const mobile = label.includes('mobile');
    const { context, page } = await openContext({ bypassCSP: true, viewport: mobile ? { width: 360, height: 740 } : undefined });
    if (who) {
      await login(page, who);
      await page.waitForURL((u) => u.pathname !== '/');
    }
    await page.goto(base + path);
    await page.locator(ready).first().waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(await axeViolations(page), []);
    await context.close();
  });
}
