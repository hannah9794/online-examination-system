// Phase 10 acceptance: marking and results, from handed-in papers to a published result a pupil can read.
// Real browser, real Security Rules, Auth + Firestore emulators, fictional data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { doc, setDoc, getDoc, collection, getDocs, query, where, Timestamp } from 'firebase/firestore';
import { startE2E, inPage, axeViolations, row } from '../helpers/e2e.js';
import { normaliseQuestion, compileExam } from '../../public/js/core/questions.js';
import { gradeFor } from '../../public/js/core/grading.js';

let E;
let scheme;
const MIN = 60_000;
const at = (offset) => Timestamp.fromMillis(Date.now() + offset);
const EXAM = 'mk';
const TITLE = 'Basic 6 Mathematics — Marking Test';
const rid = (n) => `${EXAM}_BS-2026-00${String(n).padStart(2, '0')}`;
const confirm = (page, label) => page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
const dialogGone = (page) => page.getByRole('dialog').waitFor({ state: 'detached' });
const auditActions = (targetId) => E.asOwner(async (db) => (await getDocs(query(collection(db, 'auditLogs'), where('targetId', '==', targetId)))).docs.map((d) => d.data().action).sort());

async function eventually(read, expected, ms = 8000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await read();
    if (JSON.stringify(last) === JSON.stringify(expected)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.deepEqual(last, expected);
}

const base = { subjectId: 'math', level: 6, status: 'ready' };
const BANK = [
  { id: 'q1', ...base, type: 'mcq', stem: 'What is 7 × 8?', options: [{ id: 'o1', text: '54' }, { id: 'o2', text: '56' }], correct: 'o2', marks: 2 },
  { id: 'q2', ...base, type: 'short_answer', stem: 'Name the shape with three sides.', acceptedAnswers: ['triangle'], marks: 2 },
  { id: 'q3', ...base, type: 'theory', stem: 'Explain how to share 12 oranges equally among 4 pupils.', markingGuide: '12 ÷ 4 = 3 each; mention equal groups', marks: 4 },
  { id: 'q4', ...base, type: 'fill_blank', stem: 'Half of 10 is ___.', correct: [{ accepted: ['5', 'five'] }], marks: 2 },
].map(({ id, ...q }) => ({ id, ...normaliseQuestion(q) }));

const attempt = (n, status, answers, over = {}) => ({
  examId: EXAM, studentId: `BS-2026-00${String(n).padStart(2, '0')}`, uid: `demo-student-${n}`, classId: 'b6a', teacherUid: 'demo-teacher-1',
  status, startedAt: at(-150 * MIN), lastSavedAt: at(-130 * MIN), answers, flagged: [], questionOrder: [], saveCount: 3,
  submittedAt: status === 'submitted' ? at(-130 * MIN) : null, focusLossCount: 0, clientInfo: {}, ...over,
});

before(async () => {
  E = await startE2E();
  await E.asOwner(async (db) => {
    const live = (await getDoc(doc(db, 'exams', 'demo-live'))).data();
    scheme = (await getDoc(doc(db, 'gradingSchemes', live.gradingSchemeId))).data();
    const { paper, key, totalMarks, questionCount } = compileExam(BANK);
    await setDoc(doc(db, 'exams', EXAM), { ...live, title: TITLE, totalMarks, questionCount, startsAt: at(-180 * MIN), endsAt: at(-10 * MIN), resultStatus: 'none', answersReleased: false, shuffleOptions: false });
    await setDoc(doc(db, 'examPapers', EXAM), { ...paper, updatedAt: at(0) });
    await setDoc(doc(db, 'answerKeys', EXAM), { keys: key, updatedAt: at(0) });
    const A = (n, ...rest) => setDoc(doc(db, 'attempts', `${EXAM}_BS-2026-00${String(n).padStart(2, '0')}`), attempt(n, ...rest));
    await A(7, 'submitted', { q1: 'o2', q2: ' Triangle ', q3: 'Put the oranges in 4 equal groups. Each pupil gets 3.', q4: ['five'] });
    await A(8, 'timed_out', { q1: 'o1', q2: 'square' }, { closedAt: at(-100 * MIN), closedBy: 'demo-teacher-1' });
    await A(9, 'submitted', {});
    await A(10, 'in_progress', { q1: 'o2' }, { submittedAt: null });
    // BS-2026-0011 and BS-2026-0012 never started.
  });
});
after(async () => { await E?.close(); });

test('teacher marks automatically and by hand, closes a late attempt, and submits; the marks then lock', async () => {
  const { context, page, problems } = await E.teacherAt('/exams/submissions', 'Submissions', { bypassCSP: true });
  await page.getByRole('link', { name: `Open submissions of ${TITLE}` }).click();
  await page.locator('main h1', { hasText: TITLE }).waitFor();
  assert.match(await row(page, 'BS-2026-0011').textContent(), /Did not sit/);
  await page.getByRole('button', { name: 'Start marking' }).click();
  await confirm(page, 'Start marking');
  await page.getByRole('button', { name: 'Run automatic marking' }).click();
  await page.getByText('3 papers marked, 2 absent.', { exact: false }).first().waitFor();
  assert.equal((await E.read(`exams/${EXAM}`)).resultStatus, 'marking');

  const r7 = await E.read(`results/${rid(7)}`);
  assert.deepEqual([r7.autoScore, r7.manualScore, r7.totalScore, r7.status, r7.maxScore, r7.published], [4, 2, 6, 'draft', 10, false]);
  assert.deepEqual([r7.perQuestion.q2.suggested, r7.perQuestion.q3.marked], [true, false]);
  assert.deepEqual([(await E.read(`results/${rid(9)}`)).status, (await E.read(`results/${rid(9)}`)).totalScore], ['final', 0], 'blank paper needs no marking');
  assert.equal((await E.read(`results/${rid(11)}`)).absent, true);
  assert.equal(await E.read(`results/${rid(10)}`), undefined, 'a pupil still writing is not marked');
  assert.deepEqual(await auditActions(EXAM), ['result.auto_mark']);

  const blockers = await page.locator('.blockers').innerText();
  assert.match(blockers, /1 pupil is still writing/);
  assert.match(blockers, /1 pupil has no result yet/);
  assert.match(blockers, /2 results need manual marking/);
  assert.equal(await page.getByRole('button', { name: 'Submit for approval' }).isDisabled(), true);
  assert.deepEqual(await axeViolations(page), [], 'submissions hub');

  // Manual marking: the first pupil with questions to mark.
  await page.getByRole('link', { name: 'Start manual marking' }).click();
  await page.locator('main h1', { hasText: 'Marking: Kojo Agyeman' }).waitFor();
  await page.getByText('Pupil 1 of 3', { exact: false }).waitFor();
  await page.getByText('Marking guide: 12 ÷ 4 = 3 each; mention equal groups').waitFor();
  await page.getByText('Suggested mark: 2').waitFor();
  await page.getByText('Matches an accepted answer. Check it, then save to confirm.').waitFor();
  assert.deepEqual(await axeViolations(page), [], 'marking page');
  await page.getByLabel('Marks for question 3').fill('5');
  await page.getByRole('button', { name: 'Save and next pupil' }).click();
  await page.getByText('Question 3: Enter a mark from 0 to 4.').waitFor();
  await page.getByLabel('Marks for question 3').fill('3.5');
  await page.locator('#comment-q3').fill('Good explanation. Show the division too.');
  await page.getByRole('button', { name: 'Save and next pupil' }).click();
  await page.locator('main h1', { hasText: 'Marking: Akua Appiah' }).waitFor();
  await eventually(async () => { const r = await E.read(`results/${rid(7)}`); return [r.perQuestion.q3.awarded, r.perQuestion.q3.comment, r.manualScore, r.totalScore, r.percentage, r.status]; },
    [3.5, 'Good explanation. Show the division too.', 5.5, 9.5, 95, 'final']);
  assert.equal((await E.read(`results/${rid(7)}`)).grade, gradeFor(95, scheme).grade);
  assert.deepEqual(await auditActions(rid(7)), ['result.mark']);

  // The suggestion (0 for "square") is confirmed by saving.
  assert.equal(await page.getByLabel('Marks for question 2').inputValue(), '0');
  await page.getByRole('button', { name: 'Save and next pupil' }).click();
  await eventually(async () => (await E.read(`results/${rid(8)}`)).status, 'final');

  // Close the late attempt in live monitoring, then mark it.
  await page.goto(`${E.base}/teacher/#/exams/monitor/${EXAM}`);
  await page.getByRole('button', { name: /^Close attempt of / }).click();
  await confirm(page, 'Close attempt');
  await eventually(async () => (await E.read(`attempts/${rid(10)}`)).status, 'timed_out');
  await page.goto(`${E.base}/teacher/#/exams/submissions/${EXAM}`);
  await page.getByRole('button', { name: 'Run automatic marking again' }).click();
  await page.getByText('4 papers marked, 2 absent.', { exact: false }).first().waitFor();
  assert.deepEqual([(await E.read(`results/${rid(10)}`)).totalScore, (await E.read(`results/${rid(7)}`)).perQuestion.q3.awarded], [2, 3.5], 'teacher marks survive re-marking');

  await page.getByText('Ready. The administrator checks and publishes the results.').waitFor();
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await confirm(page, 'Submit for approval');
  await page.getByText('the marks are locked').waitFor();
  assert.equal((await E.read(`exams/${EXAM}`)).resultStatus, 'submitted');

  // Locked: the marking page is read-only and the rules refuse a change.
  await page.goto(`${E.base}/teacher/#/exams/marking/${EXAM}/BS-2026-0007`);
  await page.locator('main h1', { hasText: 'Marking: Kojo Agyeman' }).waitFor();
  assert.equal(await page.getByLabel('Marks for question 3').isDisabled(), true);
  const denied = await inPage(page, `return (await attempt(f.updateDoc(f.doc(db, 'results', '${rid(7)}'), { manualScore: 6, totalScore: 10, percentage: 100, markedAt: f.serverTimestamp(), updatedAt: f.serverTimestamp() }))).code;`);
  assert.equal(denied, 'permission-denied');
  assert.deepEqual(problems, []);
  await context.close();
});

test('administrator returns the results, the teacher corrects and resubmits, then approval and publication reach the pupil', async () => {
  // Before publication the pupil cannot read the result.
  const pupil = await E.studentAt('/results', 'My results');
  const before = await inPage(pupil.page, `return (await attempt(f.getDoc(f.doc(db, 'results', '${rid(7)}')))).code;`);
  assert.equal(before, 'permission-denied');

  const admin = await E.adminAt(`/results/exam/${EXAM}`, `Results: ${TITLE}`);
  await admin.page.getByRole('button', { name: 'Return to teacher' }).click();
  await admin.page.getByRole('dialog').locator('textarea').fill('Akua’s answer to question 2 deserves 1 mark for the idea of sides.');
  await confirm(admin.page, 'Return results');
  await dialogGone(admin.page);
  await eventually(async () => (await E.read(`exams/${EXAM}`)).resultStatus, 'returned');

  const t = await E.teacherAt('/results/submit', 'Submit results for approval', { bypassCSP: true });
  await t.page.getByText('Akua’s answer to question 2 deserves 1 mark').waitFor();
  await t.page.goto(`${E.base}/teacher/#/exams/marking/${EXAM}/BS-2026-0008`);
  await t.page.locator('main h1', { hasText: 'Marking: Akua Appiah' }).waitFor();
  await t.page.getByLabel('Marks for question 2').fill('1');
  await t.page.locator('#comment-q2').fill('A square has four sides; a triangle has three.');
  await t.page.getByRole('button', { name: 'Save and stay' }).click();
  await eventually(async () => (await E.read(`results/${rid(8)}`)).totalScore, 1);
  await t.page.goto(`${E.base}/teacher/#/results/submit`);
  await t.page.getByRole('button', { name: `Submit ${TITLE} for approval` }).click();
  await confirm(t.page, 'Submit for approval');
  await eventually(async () => (await E.read(`exams/${EXAM}`)).resultStatus, 'submitted');
  await t.page.getByText('Waiting for the administrator').waitFor();
  assert.deepEqual(await axeViolations(t.page), [], 'submit page');
  await t.context.close();

  await admin.page.reload();
  await admin.page.getByRole('button', { name: 'Approve results' }).click();
  await confirm(admin.page, 'Approve');
  await admin.page.getByRole('button', { name: 'Publish' }).click();
  await admin.page.getByRole('dialog').getByLabel(/Also release the correct answers/).check();
  await confirm(admin.page, 'Publish results');
  await dialogGone(admin.page);
  await eventually(async () => [(await E.read(`exams/${EXAM}`)).resultStatus, (await E.read(`results/${rid(7)}`)).published], ['published', true]);
  await admin.context.close();

  await pupil.page.goto(`${E.base}/student/#/results/view/${EXAM}`);
  await pupil.page.locator('main h1', { hasText: TITLE }).waitFor();
  await pupil.page.getByText('9.5 / 10').first().waitFor();
  await pupil.page.getByText('Good explanation. Show the division too.').waitFor();
  const other = await inPage(pupil.page, `return (await attempt(f.getDoc(f.doc(db, 'results', '${rid(8)}')))).code;`);
  assert.equal(other, 'permission-denied');
  assert.deepEqual(pupil.problems, []);
  await pupil.context.close();
});

test('class results, CSV export and performance analysis', async () => {
  const { context, page, problems } = await E.teacherAt('/results/classes', 'Class results', { bypassCSP: true });
  await row(page, TITLE).getByText('31.3%').waitFor(); // pupils who sat: 95, 10, 0 and 20% (absent pupils left out)
  await page.getByRole('link', { name: `View results of ${TITLE}` }).click();
  await page.locator('main h1', { hasText: TITLE }).waitFor();
  assert.match(await row(page, 'BS-2026-0007').textContent(), /9\.5 \/ 10.*95\.0/s);
  assert.match(await row(page, 'BS-2026-0011').textContent(), /Absent/);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  const csv = await readFile(await download.path(), 'utf8');
  assert.match(csv, /Admission number,Name,Score,Out of,Percentage,Grade,Remark,Absent/);
  assert.match(csv, /BS-2026-0007,Kojo Agyeman,9\.5,10,95,/);
  assert.match(csv, /BS-2026-0012,[^,]+,,10,,[^,]*,[^,]*,Yes/);
  assert.deepEqual(await axeViolations(page), [], 'class results');

  await page.locator('main').getByRole('link', { name: 'Analysis', exact: true }).click();
  await page.getByRole('heading', { name: 'Average mark per question' }).waitFor();
  assert.deepEqual(await axeViolations(page), [], 'analysis');
  const table = await page.locator('figure.chart').first().locator('table').evaluate((t) => [...t.querySelectorAll('tbody tr')].map((r) => [...r.cells].map((c) => c.textContent.trim()).join(' ').replace(/\s+/g, ' ').trim()));
  assert.equal(table.length, 4);
  assert.match(table[0], /^Q1 Multiple choice 50\.0 /, 'q1: 2 of 4 pupils right');
  assert.match(table[2], /^Q3 Theory \(written answer\) 21\.9 Average 0\.88 of 4/, 'q3: 3.5 of 16 marks');
  assert.match(await page.locator('main').innerText(), /found hard: question 3 \(21\.9%\)/);
  assert.deepEqual(problems, []);
  await context.close();
});

test('other teachers cannot see or mark the examination; phone layout of the marking page', async () => {
  const other = await E.teacherAt(`/exams/submissions/${EXAM}`, 'Examination not found', { email: 'y.asare@demo.bsems.test' });
  const res = await inPage(other.page, `return [
    (await attempt(f.getDocs(f.query(f.collection(db, 'results'), f.where('examId', '==', '${EXAM}'), f.where('teacherUid', '==', 'demo-teacher-1'))))).code,
    (await attempt(f.getDoc(f.doc(db, 'answerKeys', '${EXAM}')))).code];`);
  assert.deepEqual(res, ['permission-denied', 'permission-denied']);
  await other.context.close();

  const { context, page, problems } = await E.teacherAt(`/exams/marking/${EXAM}/BS-2026-0007`, 'Marking: Kojo Agyeman', { bypassCSP: true, viewport: { width: 360, height: 740 } });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'no sideways scrolling');
  assert.deepEqual(await axeViolations(page), []);
  assert.deepEqual(problems, []);
  await context.close();
});
