// Phase 6 acceptance (part 1): Users and Academics in the administrator portal.
// Real browser, real Security Rules, Auth + Firestore emulators, fictional data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { doc, setDoc, updateDoc, collection, getDocs, query, where, Timestamp } from 'firebase/firestore';
import { startE2E, inPage, axeViolations, row, PASSWORD, AUTH, PROJECT } from '../helpers/e2e.js';

let E;
before(async () => { E = await startE2E(); });
after(async () => { await E?.close(); });

const auditActions = (targetId) => E.asOwner(async (db) => (await getDocs(query(collection(db, 'auditLogs'), where('targetId', '==', targetId)))).docs.map((d) => d.data().action));

/** Poll until read() returns the expected value (server writes finish slightly after the UI). */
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

async function submitDialog(page, label = 'Save') {
  await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
}

// ------------------------------------------------------------------ academics

test('classes: add, edit, refuse deleting a class with pupils, delete an empty class', async () => {
  const { context, page, problems } = await E.adminAt('/academics/classes', 'Classes');
  await row(page, 'Basic 6 A').waitFor();
  await page.getByRole('button', { name: 'Add class' }).click();
  const d = page.getByRole('dialog');
  await d.locator('input[name="id"]').fill('b7b');
  await d.locator('input[name="name"]').fill('Basic 7 B');
  await d.locator('select[name="level"]').selectOption('7');
  await d.locator('select[name="classTeacherUid"]').selectOption('demo-teacher-3');
  await submitDialog(page);
  await row(page, 'Basic 7 B').waitFor();
  const created = await E.read('classes/b7b');
  assert.deepEqual([created.level, created.stage, created.classTeacherUid, created.yearId, created.active], [7, 'jhs', 'demo-teacher-3', 'y2026', true]);

  // Duplicate ids are refused with a clear message.
  await page.getByRole('button', { name: 'Add class' }).click();
  await d.locator('input[name="id"]').fill('b6a');
  await d.locator('input[name="name"]').fill('Duplicate');
  await d.locator('select[name="level"]').selectOption('6');
  await submitDialog(page);
  await d.getByText('The ID "b6a" is already used.').waitFor();
  await d.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Edit Basic 7 B' }).click();
  assert.equal(await d.locator('input[name="id"]').getAttribute('readonly'), '', 'id is fixed after creation');
  await d.locator('input[name="name"]').fill('Basic 7 Blue');
  await submitDialog(page);
  await row(page, 'Basic 7 Blue').waitFor();

  await page.getByRole('button', { name: 'Delete Basic 6 A' }).click();
  await page.getByText('still has pupils').waitFor();
  await page.getByRole('button', { name: 'Delete Basic 7 Blue' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete class' }).click();
  await row(page, 'Basic 7 Blue').waitFor({ state: 'detached' });
  assert.deepEqual(problems, []);
  await context.close();
});

test('subjects: add with levels (at least one required) and edit', async () => {
  const { context, page } = await E.adminAt('/academics/subjects', 'Subjects');
  await page.getByRole('button', { name: 'Add subject' }).click();
  const d = page.getByRole('dialog');
  await d.locator('input[name="id"]').fill('french');
  await d.locator('input[name="name"]').fill('French');
  await d.locator('input[name="code"]').fill('fre');
  await submitDialog(page);
  await d.getByText('Choose at least one level.').waitFor();
  for (const l of ['Basic 7', 'Basic 8', 'Basic 9']) await d.getByLabel(l, { exact: true }).check();
  await submitDialog(page);
  await row(page, 'French').waitFor();
  const s = await E.read('subjects/french');
  assert.deepEqual([s.code, s.levels, s.active], ['FRE', [7, 8, 9], true]);
  await context.close();
});

test('academic years and terms: add, make current (audited), back again', async () => {
  const { context, page } = await E.adminAt('/academics/years', 'Academic years');
  await row(page, '2026/2027').getByText('Current year').waitFor();
  await page.getByRole('button', { name: 'Add academic year' }).click();
  const d = page.getByRole('dialog');
  await d.locator('input[name="id"]').fill('y2027');
  await d.locator('input[name="label"]').fill('2027-28');
  await d.locator('input[name="startDate"]').fill('2027-09-07');
  await d.locator('input[name="endDate"]').fill('2027-07-01');
  await submitDialog(page);
  await d.getByText('Use the format 2026/2027.').waitFor();
  await d.locator('input[name="label"]').fill('2027/2028');
  await submitDialog(page);
  await d.getByText('The end date must be after the start date.').waitFor();
  await d.locator('input[name="endDate"]').fill('2028-07-28');
  await submitDialog(page);
  await row(page, '2027/2028').waitFor();

  await page.getByRole('button', { name: 'Make current 2027/2028' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Make current' }).click();
  await row(page, '2027/2028').getByText('Current year').waitFor();
  const system = await E.read('settings/system');
  assert.equal(system.currentYearId, 'y2027');
  assert.equal(system.currentTermId, null);
  assert.equal((await E.read('academicYears/y2026')).status, 'closed');
  assert.ok((await auditActions('system')).includes('settings.update'));

  await page.goto(`${E.base}/admin/#/academics/terms`);
  await page.locator('main h1', { hasText: 'Terms' }).waitFor();
  await page.getByRole('button', { name: 'Add term' }).click();
  await d.locator('input[name="id"]').fill('t2027-1');
  await d.locator('input[name="name"]').fill('Term 1');
  await d.locator('input[name="startDate"]').fill('2027-09-07');
  await d.locator('input[name="endDate"]').fill('2027-12-17');
  await submitDialog(page);
  await page.getByRole('button', { name: 'Make current Term 1' }).first().waitFor();

  // Restore the seeded current year/term for the following tests.
  await E.asOwner(async (db) => {
    await updateDoc(doc(db, 'settings/system'), { currentYearId: 'y2026', currentTermId: 't2026-1' });
    await updateDoc(doc(db, 'academicYears/y2026'), { status: 'current' });
    await updateDoc(doc(db, 'academicYears/y2027'), { status: 'upcoming' });
  });
  await context.close();
});

// ------------------------------------------------------------------ students

test('students: search, filter, paging and CSV export', async () => {
  const { context, page } = await E.adminAt('/users/students', 'Students');
  await row(page, 'BS-2026-0001').waitFor();
  assert.equal(await page.locator('tbody tr').count(), 18);
  await page.getByLabel('Search by name or admission number').fill('BS-2026-0013');
  await page.locator('tbody tr').nth(1).waitFor({ state: 'detached' });
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.getByLabel('Search by name or admission number').fill('');
  await page.getByLabel('Class', { exact: true }).selectOption('b9a');
  await row(page, 'BS-2026-0001').waitFor({ state: 'detached' });
  assert.equal(await page.locator('tbody tr').count(), 6);
  await page.getByLabel('Class', { exact: true }).selectOption('');
  await page.getByLabel('Rows per page').selectOption('10');
  await page.getByText('Showing 1–10 of 18').waitFor();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByText('Showing 11–18 of 18').waitFor();

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  assert.equal(download.suggestedFilename(), 'students.csv');
  const csv = (await readFile(await download.path(), 'utf8')).replace(/^\ufeff/, '');
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'Admission number,Surname,First name,Other names,Gender,Date of birth,Class,Status,Has login,Guardian,Guardian phone');
  assert.equal(lines.length, 19);
  await context.close();
});

test('students: add a pupil, create a login, the pupil signs in and must change the password', async () => {
  const { context, page, problems } = await E.adminAt('/users/students', 'Students');
  await page.getByRole('button', { name: 'Add pupil' }).click();
  const d = page.getByRole('dialog');
  await d.locator('input[name="admissionNo"]').fill('bs-2026-0100');
  await d.locator('select[name="classId"]').selectOption('b6a');
  await d.locator('input[name="firstName"]').fill('Esi');
  await d.locator('input[name="lastName"]').fill('Demo-Pupil');
  await d.locator('select[name="gender"]').selectOption('F');
  await submitDialog(page, 'Add pupil');
  await page.getByText('Pupil BS-2026-0100 added.').waitFor();
  const s = await E.read('students/BS-2026-0100');
  assert.deepEqual([s.currentClassId, s.currentYearId, s.authUid, s.searchName], ['b6a', 'y2026', null, 'demo-pupil esi']);
  assert.equal((await E.read('enrolments/y2026_BS-2026-0100')).classId, 'b6a');

  await page.getByRole('button', { name: 'Create login Esi Demo-Pupil' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create login' }).click();
  const creds = page.getByRole('dialog', { name: 'Login created for Esi Demo-Pupil' });
  await creds.waitFor();
  const password = (await creds.locator('[data-temp-password]').textContent()).trim();
  assert.match(password, /^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/);
  await creds.getByRole('button', { name: 'Done' }).click();
  const linked = await E.read('students/BS-2026-0100');
  const user = await E.read(`users/${linked.authUid}`);
  assert.deepEqual([user.role, user.status, user.studentId, user.classId, user.mustChangePassword], ['student', 'active', 'BS-2026-0100', 'b6a', true]);
  assert.ok((await auditActions(linked.authUid)).includes('user.provision'));
  assert.equal(await inPage(page, 'return auth.currentUser.uid;'), 'demo-admin', 'the administrator stays signed in');
  assert.deepEqual(problems, []);
  await context.close();

  const pupil = await E.openContext({ viewport: { width: 390, height: 800 } });
  await E.login(pupil.page, 'BS-2026-0100', password);
  await pupil.page.waitForURL('**/change-password.html');
  await pupil.context.close();
});

test('students: replacing a login disables the old one; leaving the school suspends the login', async () => {
  const { context, page } = await E.adminAt('/users/students', 'Students');
  const before = await E.read('students/BS-2026-0008');
  await page.getByRole('button', { name: /^Replace login .*/ }).first().waitFor();
  const name = `${before.firstName} ${before.lastName}`;
  await page.getByRole('button', { name: `Replace login ${name}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Replace login' }).click();
  const creds = page.getByRole('dialog', { name: `Login created for ${name}` });
  const username = (await creds.locator('.credentials__value').first().textContent()).trim();
  const password = (await creds.locator('[data-temp-password]').textContent()).trim();
  assert.equal(username, 'BS-2026-0008-R2');
  await creds.getByRole('button', { name: 'Done' }).click();
  const after = await E.read('students/BS-2026-0008');
  assert.notEqual(after.authUid, before.authUid);
  assert.equal((await E.read(`users/${before.authUid}`)).status, 'disabled');

  const old = await E.openContext();
  await E.login(old.page, 'BS-2026-0008', PASSWORD);
  await old.page.getByText('This login is no longer active').waitFor();
  await old.context.close();
  const fresh = await E.openContext();
  await E.login(fresh.page, username, password);
  await fresh.page.waitForURL('**/change-password.html');
  await fresh.context.close();

  // Mark another pupil as transferred → login suspended; active again → restored.
  const s9 = await E.read('students/BS-2026-0009');
  const n9 = `${s9.firstName} ${s9.lastName}`;
  for (const status of ['transferred', 'active']) {
    await page.getByRole('button', { name: `Status ${n9}` }).click();
    await page.getByRole('dialog').locator('select[name="status"]').selectOption(status);
    await submitDialog(page);
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await eventually(async () => (await E.read(`users/${s9.authUid}`)).status, status === 'active' ? 'active' : 'suspended');
  }
  await context.close();
});

// ------------------------------------------------------------------ teachers and assignments

test('teachers: add a teacher with a temporary password, edit, suspend and reactivate', async () => {
  const { context, page } = await E.adminAt('/users/teachers', 'Teachers');
  await row(page, 'Kojo Mensah').waitFor();
  assert.equal(await row(page, '(you)').getByRole('button').count(), 0, 'no actions on your own account');
  await page.getByRole('button', { name: 'Add teacher' }).click();
  const d = page.getByRole('dialog');
  await d.locator('input[name="displayName"]').fill('Akosua Demo-Teacher');
  await d.locator('input[name="email"]').fill('akosua.teacher@demo.bsems.test');
  await submitDialog(page, 'Create login');
  const creds = page.getByRole('dialog', { name: 'Login created for Akosua Demo-Teacher' });
  const password = (await creds.locator('[data-temp-password]').textContent()).trim();
  await creds.getByRole('button', { name: 'Done' }).click();
  await row(page, 'Akosua Demo-Teacher').getByText('Not yet used').waitFor();

  // Same email again → clear message, no duplicate.
  await page.getByRole('button', { name: 'Add teacher' }).click();
  await d.locator('input[name="displayName"]').fill('Duplicate');
  await d.locator('input[name="email"]').fill('akosua.teacher@demo.bsems.test');
  await submitDialog(page, 'Create login');
  await d.getByText('An account with this email already exists.').waitFor();
  await d.getByRole('button', { name: 'Cancel' }).click();

  const t = await E.openContext();
  await E.login(t.page, 'akosua.teacher@demo.bsems.test', password);
  await t.page.waitForURL('**/change-password.html');
  await t.context.close();

  await page.getByRole('button', { name: 'Edit Yaw Asare' }).click();
  await d.locator('input[name="staffNo"]').fill('GES-0042');
  await submitDialog(page);
  await page.getByText('Profile updated.').waitFor();
  assert.equal((await E.read('users/demo-teacher-3')).staffNo, 'GES-0042');

  await page.getByRole('button', { name: 'Suspend Yaw Asare' }).click();
  await d.locator('textarea[name="reason"]').fill('Fictional test');
  await submitDialog(page, 'Suspend');
  await page.getByRole('button', { name: 'Reactivate Yaw Asare' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reactivate' }).click();
  await page.getByRole('button', { name: 'Suspend Yaw Asare' }).waitFor();
  const actions = await auditActions('demo-teacher-3');
  for (const a of ['user.update', 'user.suspend', 'user.reactivate']) assert.ok(actions.includes(a), a);

  // Reset password: Firebase emails the teacher a link (the Auth emulator records it).
  const before = (await (await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json()).oobCodes ?? [];
  await page.getByRole('button', { name: 'Reset password Yaw Asare' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send link' }).click();
  await page.getByText(/^Reset link sent to /).waitFor();
  const after = (await (await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json()).oobCodes ?? [];
  const sent = after.filter((c) => c.requestType === 'PASSWORD_RESET').length - before.filter((c) => c.requestType === 'PASSWORD_RESET').length;
  assert.equal(sent, 1, 'one password reset email');
  await context.close();
});

test('teacher assignments: adding and removing keeps the teacher’s access lists in step (audited)', async () => {
  const { context, page } = await E.adminAt('/academics/assignments', 'Teacher assignments');
  await row(page, 'Abena Owusu').first().waitFor();
  await page.getByRole('button', { name: 'Assign teacher' }).click();
  const d = page.getByRole('dialog');
  await d.locator('select[name="teacher"]').selectOption('demo-teacher-2');
  await d.locator('select[name="classId"]').selectOption('b4a');
  await d.locator('select[name="subjectId"]').selectOption('math');
  await submitDialog(page, 'Assign');
  await page.getByText('Teacher assigned.').waitFor();
  let u = await E.read('users/demo-teacher-2');
  assert.deepEqual([u.assignedClassIds, u.assignedSubjectIds], [['b4a', 'b6a', 'b9a'], ['eng', 'math']]);
  assert.equal((await E.read('teachingAssignments/y2026_demo-teacher-2_b4a_math')).active, true);

  // Duplicate refused.
  await page.getByRole('button', { name: 'Assign teacher' }).click();
  await d.locator('select[name="teacher"]').selectOption('demo-teacher-2');
  await d.locator('select[name="classId"]').selectOption('b4a');
  await d.locator('select[name="subjectId"]').selectOption('math');
  await submitDialog(page, 'Assign');
  await d.getByText('already has this class and subject').waitFor();
  await d.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Remove Abena Owusu, Mathematics Basic 4 A' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await page.getByText('Assignment removed.').waitFor();
  u = await E.read('users/demo-teacher-2');
  assert.deepEqual([u.assignedClassIds, u.assignedSubjectIds], [['b4a', 'b6a', 'b9a'], ['eng']]);

  // Deactivating the last assignment for a class removes it from the teacher's access.
  await page.getByRole('button', { name: 'Deactivate Abena Owusu, English Language Basic 4 A' }).click();
  await page.getByText('Assignment deactivated.').waitFor();
  u = await E.read('users/demo-teacher-2');
  assert.deepEqual(u.assignedClassIds, ['b6a', 'b9a']);
  assert.ok((await auditActions('demo-teacher-2')).includes('assignment.deactivate'));

  // The rules now deny that teacher the Basic 4 pupils.
  const t = await E.openContext();
  await E.login(t.page, 'a.owusu@demo.bsems.test');
  await t.page.waitForURL('**/teacher/**');
  const r = await inPage(t.page, `return attempt(f.getDocFromServer(f.doc(db, 'students', 'BS-2026-0001')));`);
  assert.equal(r.code, 'permission-denied');
  await t.context.close();
  await context.close();
});

// ------------------------------------------------------------------ enrolments

test('enrolments: moving a pupil updates the record and the login; promotion into the next year', async () => {
  await E.asOwner((db) => setDoc(doc(db, 'academicYears/y2028'), { label: '2028/2029', startDate: '2028-09-05', endDate: '2029-07-27', status: 'upcoming', createdAt: Timestamp.now(), updatedAt: Timestamp.now() }));
  const { context, page } = await E.adminAt('/academics/enrolments', 'Enrolments');
  await page.getByLabel('Class', { exact: true }).first().selectOption('b4a');
  await row(page, 'BS-2026-0002').waitFor();
  const s2 = await E.read('students/BS-2026-0002');
  await page.getByRole('button', { name: `Move ${s2.firstName} ${s2.lastName}` }).click();
  await page.getByRole('dialog').locator('select[name="classId"]').selectOption('b5a');
  await submitDialog(page, 'Move pupil');
  await row(page, 'BS-2026-0002').waitFor({ state: 'detached' });
  assert.equal((await E.read('students/BS-2026-0002')).currentClassId, 'b5a');
  assert.equal((await E.read('enrolments/y2026_BS-2026-0002')).classId, 'b5a');
  assert.equal((await E.read('users/demo-student-2')).classId, 'b5a');
  assert.ok((await auditActions('demo-student-2')).includes('user.move_class'));

  // Promote the remaining Basic 4 pupils into Basic 5 for 2028/2029 (not the current year).
  await page.getByRole('button', { name: 'Promote class' }).click();
  const d = page.getByRole('dialog');
  await d.locator('select[name="yearId"]').selectOption('y2028');
  assert.equal(await d.locator('select[name="classId"]').inputValue(), 'b5a', 'next level suggested');
  await d.getByRole('button', { name: /^Promote \d+ pupils$/ }).click();
  await page.getByText(/pupils promoted/).waitFor();
  const promoted = await E.asOwner(async (db) => (await getDocs(query(collection(db, 'enrolments'), where('yearId', '==', 'y2028')))).docs.map((x) => x.data()));
  assert.equal(promoted.length, 5);
  assert.ok(promoted.every((e) => e.classId === 'b5a' && e.status === 'active'));
  assert.equal((await E.read('enrolments/y2026_BS-2026-0001')).status, 'completed');
  assert.equal((await E.read('students/BS-2026-0001')).currentClassId, 'b4a', 'records move only when that year becomes current');
  await context.close();
});

test('a teacher cannot use the administrator services (rules deny)', async () => {
  const t = await E.openContext();
  await E.login(t.page, 'k.mensah@demo.bsems.test');
  await t.page.waitForURL('**/teacher/**');
  const r = await inPage(t.page, `
    const people = await import('/js/services/people.js');
    const acad = await import('/js/services/academics.js');
    const me = { id: 'demo-teacher-1', role: 'teacher', displayName: 'Kojo Mensah' };
    const addPupil = await attempt(people.createStudent({ admissionNo: 'HACK-1', classId: 'b6a', firstName: 'X', lastName: 'Y', gender: 'M' }));
    const assign = await attempt(acad.changeAssignment(me, me, { yearId: 'y2026', teacherUid: 'demo-teacher-1', classId: 'b4a', subjectId: 'math' }, 'add'));
    const klass = await attempt(acad.createWithId('classes', 'hack', { name: 'Hack', level: 1, stage: 'lower_primary', classTeacherUid: null, yearId: 'y2026', active: true }));
    return { addPupil: addPupil.code, assign: assign.code, klass: klass.code };
  `);
  assert.deepEqual(r, { addPupil: 'permission-denied', assign: 'permission-denied', klass: 'permission-denied' });
  await t.context.close();
});

for (const [route, heading] of [['/users/students', 'Students'], ['/users/teachers', 'Teachers'], ['/academics/classes', 'Classes'], ['/academics/enrolments', 'Enrolments'], ['/academics/assignments', 'Teacher assignments']]) {
  test(`axe: no serious or critical violations — ${heading}`, async () => {
    const { context, page } = await E.adminAt(route, heading, { bypassCSP: true });
    if (route === '/academics/enrolments') await page.getByLabel('Class', { exact: true }).first().selectOption('b6a');
    await page.locator('tbody tr').first().waitFor();
    assert.deepEqual(await axeViolations(page), []);
    await context.close();
  });
}
