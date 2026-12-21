// Phase 6 acceptance (part 2): Examinations and Results in the administrator portal.
// Real browser, real Security Rules, Auth + Firestore emulators, fictional data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { doc, setDoc, getDoc, collection, getDocs, query, where, Timestamp } from 'firebase/firestore';
import { startE2E, inPage, axeViolations, row } from '../helpers/e2e.js';

let E;
const MIN = 60_000;
const at = (offset) => Timestamp.fromMillis(Date.now() + offset);

const auditActions = (targetId) => E.asOwner(async (db) => (await getDocs(query(collection(db, 'auditLogs'), where('targetId', '==', targetId)))).docs.map((d) => d.data().action).sort());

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

const confirm = (page, label) => page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
const dialogGone = (page) => page.getByRole('dialog').waitFor({ state: 'detached' });

/** Copy the seeded demo-live exam (with paper and key) under a new id with changes. */
async function arrangeExam(id, over) {
  await E.asOwner(async (db) => {
    const base = (await getDoc(doc(db, 'exams', 'demo-live'))).data();
    await setDoc(doc(db, 'exams', id), { ...base, approvedBy: null, approvedAt: null, ...over });
    for (const c of ['examPapers', 'answerKeys']) await setDoc(doc(db, c, id), (await getDoc(doc(db, c, 'demo-live'))).data());
  });
}

const RESULT_EXAM = 'e2e-marked';
const resultId = (n) => `${RESULT_EXAM}_BS-2026-00${String(n).padStart(2, '0')}`;

before(async () => {
  E = await startE2E();
  await arrangeExam('e2e-submitted', { title: 'E2E Science Quiz (submitted)', status: 'submitted', startsAt: null, endsAt: null, proposedStartsAt: at(2 * 24 * 60 * MIN) });
  await arrangeExam('e2e-reject', { title: 'E2E Reading Test (submitted)', status: 'submitted', startsAt: null, endsAt: null });
  await arrangeExam('e2e-ended', { title: 'E2E Mental Maths (ended)', status: 'scheduled', startsAt: at(-120 * MIN), endsAt: at(-60 * MIN), approvedBy: 'demo-admin', approvedAt: at(-200 * MIN) });
  await arrangeExam(RESULT_EXAM, { title: 'E2E Number Work (marked)', status: 'closed', resultStatus: 'submitted', startsAt: at(-3 * 24 * 60 * MIN), endsAt: at(-3 * 24 * 60 * MIN + 60 * MIN), approvedBy: 'demo-admin', approvedAt: at(-4 * 24 * 60 * MIN) });
  await E.asOwner(async (db) => {
    // A pupil started the ended exam and never submitted.
    await setDoc(doc(db, 'attempts', 'e2e-ended_BS-2026-0007'), { examId: 'e2e-ended', studentId: 'BS-2026-0007', uid: 'demo-student-7', classId: 'b6a', teacherUid: 'demo-teacher-1', status: 'in_progress', startedAt: at(-110 * MIN), answers: { q1: 'a' }, flagged: [], questionOrder: ['q1', 'q2', 'q3', 'q4', 'q5'], lastSavedAt: at(-100 * MIN), saveCount: 3, submittedAt: null, focusLossCount: 1, clientInfo: {} });
    // Marked results for six Basic 6 pupils (scores out of 10).
    const scores = [[8, 2], [6, 1], [4, 0], [3, 2], [7, 3], [2, 1]];
    for (const [i, [auto, manual]] of scores.entries()) {
      const n = i + 7;
      const total = auto + manual;
      await setDoc(doc(db, 'results', resultId(n)), { examId: RESULT_EXAM, studentId: `BS-2026-00${String(n).padStart(2, '0')}`, classId: 'b6a', subjectId: 'math', termId: 't2026-1', teacherUid: 'demo-teacher-1', perQuestion: {}, autoScore: auto, manualScore: manual, totalScore: total, maxScore: 10, percentage: total * 10, grade: total >= 8 ? '1' : total >= 5 ? '3' : '6', remark: null, absent: false, status: 'final', published: false, markedBy: 'demo-teacher-1', markedAt: at(-MIN), lastAuditId: 'seed', createdAt: at(-MIN), updatedAt: at(-MIN) });
    }
  });
});
after(async () => { await E?.close(); });

// ------------------------------------------------------------------ examinations

test('exam approvals: approve and schedule a submitted exam; the window is validated and audited', async () => {
  const { context, page, problems } = await E.adminAt('/exams/approvals', 'Examination approvals');
  await row(page, 'E2E Science Quiz').waitFor();
  assert.equal(await row(page, 'Basic 6 Mathematics — Class Test 1').count(), 0, 'scheduled exams are not listed for approval');
  await page.getByRole('link', { name: 'Open E2E Science Quiz (submitted)' }).click();
  await page.locator('main h1', { hasText: 'E2E Science Quiz' }).waitFor();
  // Staff preview shows the paper with the correct answer marked.
  await page.locator('.question-preview li.is-correct', { hasText: '36' }).waitFor();
  await page.getByText('Accepted answers: 25; twenty-five; twenty five').waitFor();

  await page.getByRole('button', { name: 'Approve and schedule' }).click();
  const d = page.getByRole('dialog');
  // A window shorter than the 30-minute exam is refused.
  const day = new Date(Date.now() + 2 * 24 * 60 * MIN).toISOString().slice(0, 10);
  await d.locator('input[name="startsAt"]').fill(`${day}T09:00`);
  await d.locator('input[name="endsAt"]').fill(`${day}T09:20`);
  await confirm(page, 'Schedule');
  await d.getByText('at least as long as the exam (30 minutes)').waitFor();
  await d.locator('input[name="endsAt"]').fill(`${day}T11:00`);
  await confirm(page, 'Schedule');
  await dialogGone(page);
  await page.getByText('Examination scheduled.').waitFor();
  const exam = await E.read('exams/e2e-submitted');
  assert.equal(exam.status, 'scheduled');
  assert.equal(exam.approvedBy, 'demo-admin');
  assert.equal(exam.startsAt.toDate().toISOString(), `${day}T09:00:00.000Z`, 'Ghana time is GMT');
  assert.deepEqual(await auditActions('e2e-submitted'), ['exam.schedule']);

  // Upcoming: can be rescheduled or unscheduled.
  await page.getByRole('button', { name: 'Unschedule' }).waitFor();
  await page.getByRole('button', { name: 'Unschedule' }).click();
  await confirm(page, 'Unschedule');
  await page.getByRole('button', { name: 'Schedule', exact: true }).waitFor();
  await eventually(async () => (await E.read('exams/e2e-submitted')).status, 'approved');
  assert.deepEqual(problems, []);
  await context.close();
});

test('exam approvals: returning to the teacher needs a note', async () => {
  const { context, page } = await E.adminAt('/exams/view/e2e-reject', 'E2E Reading Test');
  await page.getByRole('button', { name: 'Return to teacher' }).click();
  await confirm(page, 'Return to teacher');
  await page.getByRole('dialog').getByText('is required').waitFor();
  await page.getByRole('dialog').locator('textarea[name="note"]').fill('Question 3 has two correct options. Please fix.');
  await confirm(page, 'Return to teacher');
  await dialogGone(page);
  await eventually(async () => { const e = await E.read('exams/e2e-reject'); return [e.status, e.reviewNote]; }, ['rejected', 'Question 3 has two correct options. Please fix.']);
  await page.getByText('Question 3 has two correct options').waitFor();
  // A returned exam may be deleted (with its paper and key).
  await page.getByRole('button', { name: 'Delete' }).click();
  await confirm(page, 'Delete examination');
  await page.locator('main h1', { hasText: 'Manage examinations' }).waitFor();
  assert.equal(await E.read('exams/e2e-reject'), undefined);
  assert.equal(await E.read('answerKeys/e2e-reject'), undefined);
  assert.deepEqual(await auditActions('e2e-reject'), ['exam.delete', 'exam.reject']);
  await context.close();
});

test('manage: search and status filter; scheduled exams cannot be deleted by the rules', async () => {
  const { context, page } = await E.adminAt('/exams/manage', 'Manage examinations');
  await row(page, 'Class Test 1').waitFor();
  await page.getByLabel('Status').selectOption('draft');
  await row(page, 'Mock (draft)').waitFor();
  assert.equal(await row(page, 'Class Test 1').count(), 0);
  await page.getByLabel('Status').selectOption('');
  await page.getByRole('searchbox').fill('mental');
  await row(page, 'Class Test 1').waitFor({ state: 'detached' });
  await row(page, 'E2E Mental Maths').waitFor();
  assert.equal(await page.locator('tbody tr').count(), 1);
  const res = await inPage(page, `
    const b = f.writeBatch(db); b.delete(f.doc(db, 'exams', 'demo-live'));
    return attempt(b.commit());`);
  assert.equal(res.code, 'permission-denied');
  await context.close();
});

test('live monitoring: expired attempt is closed, then the exam is closed and archived', async () => {
  const { context, page, problems } = await E.adminAt('/exams/live', 'Live monitoring');
  await row(page, 'Class Test 1').waitFor();
  await page.getByRole('link', { name: 'Monitor E2E Mental Maths (ended)' }).click();
  await page.locator('main h1', { hasText: 'E2E Mental Maths' }).waitFor();
  const r = row(page, 'BS-2026-0007');
  await r.getByText('1 of 5').waitFor();
  await page.getByRole('button', { name: /^Close attempt of / }).click();
  await confirm(page, 'Close attempt');
  await eventually(async () => (await E.read('attempts/e2e-ended_BS-2026-0007')).status, 'timed_out');
  const a = await E.read('attempts/e2e-ended_BS-2026-0007');
  assert.deepEqual([a.closedBy, a.answers], ['demo-admin', { q1: 'a' }], 'saved answers are kept');
  await page.getByRole('link', { name: 'Examination details' }).click();
  await page.getByRole('button', { name: 'Close examination' }).click();
  await confirm(page, 'Close');
  await page.getByRole('button', { name: 'Archive' }).waitFor();
  await page.getByRole('button', { name: 'Archive' }).click();
  await confirm(page, 'Archive');
  await eventually(async () => (await E.read('exams/e2e-ended')).status, 'archived');
  assert.deepEqual(await auditActions('e2e-ended'), ['exam.archive', 'exam.close']);
  await page.goto(`${E.base}/admin/#/exams/history`);
  await row(page, 'E2E Mental Maths').waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});

// ------------------------------------------------------------------ results

test('results: approve, correct a mark (audited), publish with answers, students see only published results', async () => {
  const { context, page, problems } = await E.adminAt('/results/approvals', 'Result approvals');
  await page.getByRole('link', { name: 'Open results of E2E Number Work (marked)' }).click();
  await page.locator('main h1', { hasText: 'Results: E2E Number Work' }).waitFor();
  await page.locator('.stat', { hasText: 'Pupils marked' }).getByText('6').waitFor();
  await page.locator('.stat', { hasText: 'Average' }).getByText('65.0%').waitFor();

  // Students cannot read unpublished results.
  const student = await E.openContext();
  await E.login(student.page, 'BS-2026-0007');
  const before = await inPage(student.page, `return attempt(f.getDoc(f.doc(db, 'results', '${resultId(7)}')).then((s) => s.data()));`);
  assert.equal(before.code, 'permission-denied');

  // Correct a mark.
  await page.getByRole('button', { name: /^Correct .*BS-2026-0009|^Correct / }).first().waitFor();
  const target = row(page, 'BS-2026-0009');
  await target.getByRole('button', { name: /^Correct / }).click();
  const d = page.getByRole('dialog');
  await d.locator('input[name="manualScore"]').fill('9');
  await d.locator('input[name="reason"]').fill('Re-checked question 5');
  await confirm(page, 'Save correction');
  await d.getByText('cannot be more than 10').waitFor();
  await d.locator('input[name="manualScore"]').fill('2.5');
  await confirm(page, 'Save correction');
  await dialogGone(page);
  await eventually(async () => { const x = await E.read(`results/${resultId(9)}`); return [x.manualScore, x.totalScore, x.percentage, x.markedBy]; }, [2.5, 6.5, 65, 'demo-admin']);
  assert.deepEqual(await auditActions(resultId(9)), ['result.correct']);

  await page.getByRole('button', { name: 'Return to teacher' }).waitFor();
  await page.getByRole('button', { name: 'Approve results' }).click();
  await confirm(page, 'Approve');
  await page.getByRole('button', { name: 'Publish' }).waitFor();
  await page.getByRole('button', { name: 'Publish' }).click();
  await d.getByLabel(/Also release the correct answers/).check();
  await confirm(page, 'Publish results');
  await dialogGone(page);
  await page.getByRole('button', { name: 'Unpublish' }).waitFor();
  const exam = await E.read(`exams/${RESULT_EXAM}`);
  assert.deepEqual([exam.resultStatus, exam.answersReleased], ['published', true]);
  await eventually(async () => (await E.read(`results/${resultId(12)}`)).published, true);

  const after = await inPage(student.page, `return attempt(f.getDoc(f.doc(db, 'results', '${resultId(7)}')).then((s) => s.data().totalScore));`);
  assert.deepEqual(after, { ok: true, value: 10 });
  const other = await inPage(student.page, `return attempt(f.getDoc(f.doc(db, 'results', '${resultId(8)}')).then((s) => s.data()));`);
  assert.equal(other.code, 'permission-denied', 'a pupil cannot read another pupil’s result');

  // Unpublish withdraws them again.
  await page.getByRole('button', { name: 'Unpublish' }).click();
  await confirm(page, 'Unpublish');
  await eventually(async () => (await E.read(`results/${resultId(7)}`)).published, false);
  const withdrawn = await inPage(student.page, `return attempt(f.getDoc(f.doc(db, 'results', '${resultId(7)}')).then((s) => s.data()));`);
  assert.equal(withdrawn.code, 'permission-denied');
  assert.deepEqual(await auditActions(RESULT_EXAM), ['result.approve', 'result.publish', 'result.unpublish']);

  // CSV export of the table.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  const text = await (await import('node:fs/promises')).readFile(await download.path(), 'utf8');
  assert.match(text, /Admission number,Pupil,Objective marks/);
  assert.match(text, /BS-2026-0009,.*,4,2\.5,6\.5,10,65,/);
  assert.deepEqual(problems, []);
  await student.context.close();
  await context.close();
});

test('grading schemes: bands are validated, schemes in use cannot be deleted', async () => {
  const { context, page, problems } = await E.adminAt('/results/grading', 'Grading schemes');
  await row(page, 'primary-example').or(row(page, 'Primary')).first().waitFor();
  await page.getByRole('button', { name: 'Add grading scheme' }).click();
  const d = page.getByRole('dialog');
  await d.locator('input[name="id"]').fill('pass-fail');
  await d.locator('input[name="name"]').fill('Pass or fail (test)');
  await d.getByLabel('Basic 1', { exact: true }).check();
  await d.getByLabel('Grade (band 1)').fill('Pass');
  await d.getByLabel('From % (band 1)').fill('50');
  await d.getByLabel('To % (band 1)').fill('100');
  await confirm(page, 'Save');
  await d.getByText('The lowest band must start at 0.').waitFor();
  await d.getByRole('button', { name: 'Add band' }).click();
  await d.getByLabel('Grade (band 2)').fill('Fail');
  await d.getByLabel('From % (band 2)').fill('0');
  await d.getByLabel('To % (band 2)').fill('49.99');
  await d.getByLabel('Remark (band 2)').fill('Needs support');
  await confirm(page, 'Save');
  await dialogGone(page);
  await row(page, 'Pass or fail (test)').waitFor();
  const g = await E.read('gradingSchemes/pass-fail');
  assert.deepEqual(g.bands.map((b) => [b.grade, b.min, b.max]), [['Pass', 50, 100], ['Fail', 0, 49.99]]);

  const inUse = (await E.read('gradingSchemes/primary-example')).name;
  await page.getByRole('button', { name: `Delete ${inUse}` }).click();
  await page.getByText('is used by examinations and cannot be deleted').waitFor();
  await page.getByRole('button', { name: 'Delete Pass or fail (test)' }).click();
  await confirm(page, 'Delete scheme');
  await row(page, 'Pass or fail (test)').waitFor({ state: 'detached' });
  assert.deepEqual(problems, []);
  await context.close();
});

test('accessibility: exam detail, monitor, results and grading pages have no serious axe violations', async () => {
  const { context, page } = await E.adminAt('/exams/view/demo-live', 'Class Test 1', { bypassCSP: true });
  await page.locator('.question-preview').first().waitFor();
  assert.deepEqual(await axeViolations(page), []);
  for (const [route, ready] of [['/exams/live/demo-live', 'tbody tr'], [`/results/exam/${RESULT_EXAM}`, 'tbody tr'], ['/results/grading', 'tbody tr'], ['/exams/schedule', 'main h1']]) {
    await page.goto(`${E.base}/admin/#${route}`);
    await page.locator(ready).first().waitFor();
    assert.deepEqual(await axeViolations(page), [], route);
  }
  await context.close();
});
