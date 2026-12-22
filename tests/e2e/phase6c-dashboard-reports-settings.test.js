// Phase 6 acceptance (part 3): dashboard, reports, audit log, settings, data export/restore, announcements.
// Real browser, real Security Rules, Auth + Firestore emulators, fictional data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { doc, setDoc, getDoc, collection, getDocs, query, where, Timestamp } from 'firebase/firestore';
import { startE2E, inPage, axeViolations, row } from '../helpers/e2e.js';

let E;
const MIN = 60_000;
const at = (offset) => Timestamp.fromMillis(Date.now() + offset);
const confirm = (page, label) => page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
const audits = (action) => E.asOwner(async (db) => (await getDocs(query(collection(db, 'auditLogs'), where('action', '==', action)))).docs.map((d) => d.data()));

async function eventually(read, expected, ms = 5000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await read();
    if (JSON.stringify(last) === JSON.stringify(expected)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.deepEqual(last, expected);
}

before(async () => {
  E = await startE2E();
  // An examination with approved results in the current term (Basic 6), and a submitted one (dashboard to-do).
  await E.asOwner(async (db) => {
    const base = (await getDoc(doc(db, 'exams', 'demo-live'))).data();
    await setDoc(doc(db, 'exams', 'r-approved'), { ...base, title: 'Report Test Maths', status: 'closed', resultStatus: 'approved', startsAt: at(-5 * 24 * 60 * MIN), endsAt: at(-5 * 24 * 60 * MIN + 60 * MIN) });
    await setDoc(doc(db, 'exams', 'r-submitted'), { ...base, title: 'Waiting Science Quiz', status: 'submitted', startsAt: null, endsAt: null });
    const scores = { 7: 9, 8: 6, 9: 4, 10: 7, 11: 3 };
    for (const [n, total] of Object.entries(scores)) {
      const sid = `BS-2026-00${String(n).padStart(2, '0')}`;
      await setDoc(doc(db, 'results', `r-approved_${sid}`), { examId: 'r-approved', studentId: sid, classId: 'b6a', subjectId: 'math', termId: 't2026-1', teacherUid: 'demo-teacher-1', perQuestion: {}, autoScore: total, manualScore: 0, totalScore: total, maxScore: 10, percentage: total * 10, grade: null, remark: null, absent: false, status: 'final', published: false, markedBy: 'demo-teacher-1', markedAt: at(-MIN), lastAuditId: 'seed', createdAt: at(-MIN), updatedAt: at(-MIN) });
    }
    // Older audit history so the log has several pages.
    for (let i = 0; i < 25; i++) {
      await setDoc(doc(db, 'auditLogs', `old-${i}`), { actorUid: 'demo-admin', actorRole: 'admin', action: 'user.update', targetType: 'users', targetId: 'demo-teacher-2', summary: `Earlier change ${i}`, at: at(-(30 + i) * 24 * 60 * MIN) });
    }
    await setDoc(doc(db, 'results', 'r-approved_BS-2026-0012'), { examId: 'r-approved', studentId: 'BS-2026-0012', classId: 'b6a', subjectId: 'math', termId: 't2026-1', teacherUid: 'demo-teacher-1', perQuestion: {}, autoScore: 0, manualScore: 0, totalScore: 0, maxScore: 10, percentage: 0, grade: null, remark: null, absent: true, status: 'final', published: false, markedBy: 'demo-teacher-1', markedAt: at(-MIN), lastAuditId: 'seed', createdAt: at(-MIN), updatedAt: at(-MIN) });
  });
});
after(async () => { await E?.close(); });

test('dashboard: real counts, pending work, open exams, class average chart and recent activity', async () => {
  const { context, page, problems } = await E.adminAt('/dashboard', 'Dashboard');
  const stat = (label) => page.locator('.stat', { hasText: label }).locator('.stat__value');
  await stat('Active pupils').waitFor();
  assert.equal(await stat('Active pupils').textContent(), '18');
  assert.equal(await stat('Active teachers').textContent(), '3');
  assert.equal(await stat('Examinations open now').textContent(), '1');
  // 1 account request + 1 exam to approve.
  assert.equal(await stat('Waiting for you').textContent(), '2');
  await page.getByText('1 account request').waitFor();
  await page.getByText('1 examination to approve').waitFor();
  await page.getByRole('link', { name: 'Monitor Basic 6 Mathematics — Class Test 1' }).waitFor();
  // Basic 6 A average of the approved results, absent pupil excluded: (90+60+40+70+30)/5 = 58.
  const bar = page.locator('.chart__row', { hasText: 'Basic 6 A' });
  await bar.waitFor();
  assert.equal(await bar.getAttribute('aria-label'), 'Basic 6 A: 58.0%. 5 results. Pass rate 60%');
  await bar.hover();
  await page.locator('.chart__tooltip:not([hidden])', { hasText: 'Pass rate 60%' }).waitFor();
  await page.getByText('Show as table').click();
  await page.locator('.chart__table td', { hasText: '58.0' }).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test('reports: student, class and exam reports with CSV downloads', async () => {
  const { context, page, problems } = await E.adminAt('/reports/classes', 'Class performance');
  await page.getByLabel('Class').selectOption('b6a');
  const r = row(page, 'BS-2026-0007');
  await r.waitFor();
  assert.match(await r.textContent(), /90\.0.*90\.0.*1/);
  assert.match(await row(page, 'BS-2026-0012').textContent(), /Abs/);
  let [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  let csv = await readFile(await dl.path(), 'utf8');
  assert.match(csv, /Admission number,Pupil,Mathematics: Report Test Maths,Average %,Position/);
  assert.match(csv, /BS-2026-0012,.*,absent,,/);

  await page.goto(`${E.base}/admin/#/reports/students`);
  await page.locator('main h1', { hasText: 'Student performance' }).waitFor();
  await page.getByLabel('Class').selectOption('b6a');
  await page.getByLabel('Pupil').selectOption('BS-2026-0008');
  // Wait for the chosen pupil's row (the previously shown pupil has the same examination).
  await row(page, 'Report Test Maths').filter({ hasText: '6 / 10' }).waitFor();
  assert.match(await row(page, 'Report Test Maths').textContent(), /6 \/ 10.*60\.0/);

  await page.goto(`${E.base}/admin/#/reports/exams`);
  await row(page, 'Report Test Maths').waitFor();
  assert.match(await row(page, 'Report Test Maths').textContent(), /5.*1.*58\.0.*60\.0.*90\.0 \/ 30\.0.*60%/);
  [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  csv = await readFile(await dl.path(), 'utf8');
  assert.match(csv, /Report Test Maths,Basic 6 A,Mathematics,.*,5,1,58,60,90,30,60,Approved/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('settings: school and system changes are saved and audited; registration switch is enforced by the server', async () => {
  const { context, page, problems } = await E.adminAt('/settings/school', 'School information');
  await page.getByLabel('School name').fill('Demo Basic School (fictional, renamed)');
  await page.getByLabel('Motto').fill('Learning together');
  await page.getByRole('button', { name: 'Save school information' }).click();
  await page.getByText('School information saved.').waitFor();
  const school = await E.read('settings/school');
  assert.deepEqual([school.name, school.motto, school.district], ['Demo Basic School (fictional, renamed)', 'Learning together', 'Demo District']);

  await page.goto(`${E.base}/admin/#/settings/system`);
  await page.locator('main h1', { hasText: 'System configuration' }).waitFor();
  await page.getByLabel(/Allow people to request accounts/).uncheck();
  await page.getByLabel(/Maintenance mode/).check();
  await page.getByRole('button', { name: 'Save configuration' }).click();
  await page.getByText('Configuration saved.').waitFor();
  const sys = await E.read('settings/system');
  assert.deepEqual([sys.allowSelfRegistration, sys.maintenanceMode, sys.bootstrapLocked], [false, true, true]);
  const logged = await audits('settings.update');
  assert.ok(logged.some((a) => a.targetId === 'system' && /allowSelfRegistration = false/.test(a.summary)));
  assert.ok(logged.some((a) => a.targetId === 'school'));

  // A teacher now sees the maintenance notice.
  const t = await E.openContext();
  await E.login(t.page, 'k.mensah@demo.bsems.test');
  await t.page.getByText('Maintenance in progress').waitFor();
  await t.context.close();

  // Self-registration is now refused by the rules.
  const anon = await E.openContext();
  await anon.page.goto(`${E.base}/register.html`);
  const res = await inPage(anon.page, `
    const cred = await a.createUserWithEmailAndPassword(auth, 'late.request@demo.bsems.test', 'Late-pass-2026');
    return attempt(f.setDoc(f.doc(db, 'users', cred.user.uid), { displayName: 'Late Request', email: 'late.request@demo.bsems.test', searchName: 'late request', requestedRole: 'teacher', role: null, status: 'pending', phone: null, createdAt: f.serverTimestamp(), updatedAt: f.serverTimestamp() }));`);
  assert.equal(res.code, 'permission-denied');
  await anon.context.close();

  // Restore the defaults for other tests.
  await page.getByLabel(/Allow people to request accounts/).check();
  await page.getByLabel(/Maintenance mode/).uncheck();
  await page.getByRole('button', { name: 'Save configuration' }).click();
  await eventually(async () => (await E.read('settings/system')).maintenanceMode, false);
  assert.deepEqual(problems, []);
  await context.close();
});

test('profile: the administrator can change their own name', async () => {
  const { context, page } = await E.adminAt('/settings/profile', 'Profile');
  await page.getByLabel('Full name').fill('Adwoa Demo-Admin Mensah');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.getByText('Profile saved.').waitFor();
  assert.equal((await E.read('users/demo-admin')).displayName, 'Adwoa Demo-Admin Mensah');
  await page.getByLabel('Full name').fill('Adwoa Demo-Admin');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await eventually(async () => (await E.read('users/demo-admin')).displayName, 'Adwoa Demo-Admin');
  await context.close();
});

test('announcements: post to a class (audience required) and delete', async () => {
  const { context, page, problems } = await E.adminAt('/announcements', 'Announcements');
  await page.getByRole('button', { name: 'New announcement' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Title').fill('Sports day');
  await d.getByLabel('Message').fill('Sports day is on Friday. Wear your house colours.');
  await d.getByLabel('Send to').selectOption('class');
  await confirm(page, 'Post announcement');
  await d.getByText('Choose a class.').waitFor();
  await d.getByLabel('Class').selectOption('b6a');
  await confirm(page, 'Post announcement');
  await row(page, 'Sports day').waitFor();
  const saved = await E.asOwner(async (db) => (await getDocs(query(collection(db, 'notifications'), where('title', '==', 'Sports day')))).docs.map((x) => x.data()));
  assert.deepEqual([saved[0].audienceType, saved[0].audienceValue, saved[0].createdBy, saved[0].kind], ['class', 'b6a', 'demo-admin', 'announcement']);

  // A Basic 6 pupil can read it; a Basic 4 pupil cannot.
  const p6 = await E.openContext();
  await E.login(p6.page, 'BS-2026-0007');
  const seen = await inPage(p6.page, `return attempt(f.getDocs(f.query(f.collection(db, 'notifications'), f.where('audienceType', '==', 'class'), f.where('audienceValue', '==', 'b6a'))).then((s) => s.docs.map((x) => x.data().title)));`);
  assert.ok(seen.ok && seen.value.includes('Sports day'));
  await p6.context.close();
  const p4 = await E.openContext();
  await E.login(p4.page, 'BS-2026-0001');
  const hidden = await inPage(p4.page, `return attempt(f.getDocs(f.query(f.collection(db, 'notifications'), f.where('audienceType', '==', 'class'), f.where('audienceValue', '==', 'b6a'))).then((s) => s.size));`);
  assert.equal(hidden.code, 'permission-denied');
  await p4.context.close();

  await page.getByRole('button', { name: 'Delete Sports day' }).click();
  await confirm(page, 'Delete announcement');
  await row(page, 'Sports day').waitFor({ state: 'detached' });
  assert.deepEqual(problems, []);
  await context.close();
});

test('audit log: newest first, filter by record type, cursor pagination', async () => {
  const { context, page, problems } = await E.adminAt('/reports/audit', 'Audit logs');
  await page.locator('tbody tr').first().waitFor();
  await page.getByLabel('Record type').selectOption('settings');
  // Wait for the filtered page itself (the newest unfiltered rows are settings changes too).
  await page.waitForFunction(() => { const c = [...document.querySelectorAll('tbody tr code')]; return c.length > 0 && c.every((x) => x.textContent.startsWith('settings.')); });
  const actions = await page.locator('tbody tr code').allTextContents();
  assert.ok(actions.length >= 3 && actions.every((a) => a.startsWith('settings.')), actions.join(','));
  // Ten per page → Next and Previous move through cursor pages.
  await page.getByLabel('Rows per page').selectOption('10');
  await page.getByLabel('Record type').selectOption('');
  await page.locator('tbody tr').nth(9).waitFor();
  const first = await page.locator('tbody tr').first().textContent();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByText(/^Showing 11–/).waitFor();
  assert.notEqual(await page.locator('tbody tr').first().textContent(), first);
  await page.getByRole('button', { name: 'Previous' }).click();
  await page.getByText(/^Showing 1–10/).waitFor();
  assert.equal(await page.locator('tbody tr').first().textContent(), first);
  assert.deepEqual(problems, []);
  await context.close();
});

test('data: full export (audited, includes all collections), validated restore of reference data only', async () => {
  const { context, page, problems } = await E.adminAt('/settings/data', 'Data export and recovery');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download full export (JSON)' }).click()]);
  const data = JSON.parse(await readFile(await dl.path(), 'utf8'));
  assert.equal(data.format, 'bsems-export');
  assert.ok(data.collections.answerKeys.length >= 3 && data.collections.results.length >= 6 && data.collections.auditLogs.length > 0);
  assert.equal(data.collections.classes.find((c) => c.id === 'b6a').name, 'Basic 6 A');
  assert.ok((await audits('data.export')).length === 1);

  // Edit the file: rename a class, add a subject, add an invalid class, and try to smuggle in a result change.
  data.collections.classes.find((c) => c.id === 'b6a').name = 'Basic 6 Gold';
  data.collections.subjects.push({ id: 'french', name: 'French', code: 'FRE', levels: [7, 8, 9], active: true });
  data.collections.classes.push({ id: 'bad-class', name: '', level: 12, stage: 'nursery', yearId: 'y2026', active: true });
  data.collections.results.find((r) => r.id === 'r-approved_BS-2026-0011').totalScore = 10;
  const file = join(tmpdir(), `bsems-restore-${Date.now()}.json`);
  await writeFile(file, JSON.stringify(data));
  await page.getByLabel('Export file (.json)').setInputFiles(file);
  await page.getByRole('button', { name: 'Check file' }).click();
  await page.getByRole('dialog').waitFor();
  await page.locator('tbody tr', { hasText: 'classes' }).getByText('1 (bad-class)').waitFor();
  await confirm(page, 'Restore');
  await page.getByText('Data restored.').waitFor();
  assert.equal((await E.read('classes/b6a')).name, 'Basic 6 Gold');
  assert.equal((await E.read('subjects/french')).name, 'French');
  assert.equal(await E.read('classes/bad-class'), undefined);
  assert.equal((await E.read('results/r-approved_BS-2026-0011')).totalScore, 3, 'results are never restored');
  assert.equal((await audits('data.import')).length, 1);

  // A file that is not an export is refused.
  const junk = join(tmpdir(), `bsems-junk-${Date.now()}.json`);
  await writeFile(junk, JSON.stringify({ hello: 'world' }));
  await page.getByLabel('Export file (.json)').setInputFiles(junk);
  await page.getByRole('button', { name: 'Check file' }).click();
  await page.getByText('This is not a BSEMS export file.').waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

test('accessibility: dashboard, reports, settings and announcements have no serious axe violations', async () => {
  const { context, page } = await E.adminAt('/dashboard', 'Dashboard', { bypassCSP: true });
  await page.locator('.chart__row').first().waitFor();
  assert.deepEqual(await axeViolations(page), [], '/dashboard');
  for (const [route, ready] of [['/reports/classes', 'tbody tr'], ['/reports/exams', 'tbody tr'], ['/reports/audit', 'tbody tr'],
    ['/settings/school', 'form'], ['/settings/system', 'form'], ['/settings/data', 'main h1'], ['/settings/profile', 'form'], ['/announcements', 'main h1']]) {
    await page.goto(`${E.base}/admin/#${route}`);
    await page.locator(ready).first().waitFor();
    assert.deepEqual(await axeViolations(page), [], route);
  }
  await context.close();
});
