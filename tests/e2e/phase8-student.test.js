// Phase 8 acceptance: the student portal.
// Real browser, real Security Rules, Auth + Firestore emulators, fictional data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import { startE2E, inPage, axeViolations } from '../helpers/e2e.js';

let E;
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const at = (offset) => Timestamp.fromMillis(Date.now() + offset);
const ME = 'BS-2026-0007';      // Basic 6 A
const CLASSMATE = 'BS-2026-0008';

const result = (examId, studentId, over = {}) => ({
  examId, studentId, classId: 'b6a', subjectId: 'math', termId: 't2026-1', teacherUid: 'demo-teacher-1', perQuestion: {},
  autoScore: 0, manualScore: 0, totalScore: 0, maxScore: 10, percentage: 0, grade: null, remark: null, absent: false,
  status: 'final', published: true, markedBy: 'demo-teacher-1', markedAt: at(-MIN), lastAuditId: 'seed', createdAt: at(-MIN), updatedAt: at(-MIN), ...over,
});

before(async () => {
  E = await startE2E();
  await E.asOwner(async (db) => {
    const base = (await getDoc(doc(db, 'exams', 'demo-live'))).data();
    const paper = (await getDoc(doc(db, 'examPapers', 'demo-live'))).data();
    const key = (await getDoc(doc(db, 'answerKeys', 'demo-live'))).data();
    const exam = (id, over) => setDoc(doc(db, 'exams', id), { ...base, ...over });
    // Published with answers released: the pupil can review the paper.
    await exam('p-math', { title: 'Mathematics — Week 3 Quiz', status: 'closed', resultStatus: 'published', answersReleased: true, startsAt: at(-10 * DAY), endsAt: at(-10 * DAY + 60 * MIN) });
    await setDoc(doc(db, 'examPapers', 'p-math'), paper);
    await setDoc(doc(db, 'answerKeys', 'p-math'), key);
    await setDoc(doc(db, 'attempts', `p-math_${ME}`), {
      examId: 'p-math', studentId: ME, uid: 'demo-student-7', classId: 'b6a', teacherUid: 'demo-teacher-1', status: 'submitted',
      startedAt: at(-10 * DAY), lastSavedAt: at(-10 * DAY + 20 * MIN), submittedAt: at(-10 * DAY + 20 * MIN), saveCount: 9, focusLossCount: 0,
      answers: { q1: 'a', q2: 'true', q3: ['25'], q4: 'hexagon', q5: 'Divide 24 by 6.' }, flagged: [], questionOrder: ['q1', 'q2', 'q3', 'q4', 'q5'], clientInfo: {},
    });
    await setDoc(doc(db, 'results', `p-math_${ME}`), result('p-math', ME, {
      perQuestion: { q1: { awarded: 2, max: 2, auto: true, comment: '' }, q2: { awarded: 0, max: 1, auto: true, comment: '' }, q3: { awarded: 2, max: 2, auto: true, comment: '' },
        q4: { awarded: 2, max: 2, auto: false, comment: '' }, q5: { awarded: 2, max: 3, auto: false, comment: 'Good, but show your working.' } },
      autoScore: 4, manualScore: 4, totalScore: 8, percentage: 80, grade: 'A', remark: 'Excellent', markedAt: at(-9 * DAY) }));
    await setDoc(doc(db, 'attempts', `p-math_${CLASSMATE}`), { examId: 'p-math', studentId: CLASSMATE, uid: 'demo-student-8', classId: 'b6a', status: 'submitted', startedAt: at(-10 * DAY), submittedAt: at(-10 * DAY + 25 * MIN), answers: { q1: 'b' }, flagged: [] });
    await setDoc(doc(db, 'results', `p-math_${CLASSMATE}`), result('p-math', CLASSMATE, { totalScore: 3, autoScore: 3, percentage: 30, grade: 'E' }));
    // Archived, published without answers: marks only.
    await exam('p-sci', { title: 'Science — Plants Test', subjectId: 'sci', status: 'archived', resultStatus: 'published', answersReleased: false, startsAt: at(-20 * DAY), endsAt: at(-20 * DAY + 60 * MIN) });
    await setDoc(doc(db, 'examPapers', 'p-sci'), paper);
    await setDoc(doc(db, 'attempts', `p-sci_${ME}`), { examId: 'p-sci', studentId: ME, uid: 'demo-student-7', classId: 'b6a', status: 'submitted', startedAt: at(-20 * DAY), submittedAt: at(-20 * DAY + 30 * MIN), answers: {}, flagged: [] });
    await setDoc(doc(db, 'results', `p-sci_${ME}`), result('p-sci', ME, { subjectId: 'sci', perQuestion: { q1: { awarded: 1, max: 2, auto: true, comment: 'Check the leaf diagram.' } }, totalScore: 4, autoScore: 4, percentage: 40, grade: 'D', remark: 'Fair', markedAt: at(-19 * DAY) }));
    // Marked but not yet published: must never reach the pupil.
    await exam('p-unpub', { title: 'English — Unpublished Test', subjectId: 'eng', status: 'closed', resultStatus: 'approved', startsAt: at(-3 * DAY), endsAt: at(-3 * DAY + 60 * MIN) });
    await setDoc(doc(db, 'results', `p-unpub_${ME}`), result('p-unpub', ME, { subjectId: 'eng', published: false, totalScore: 9, autoScore: 9, percentage: 90 }));
    // Group exams: one for a classmate only (hidden), one for me (upcoming).
    await exam('grp-other', { title: 'Resit for one classmate', studentIds: [CLASSMATE] });
    await exam('grp-me', { title: 'Mathematics — Catch-up Test', studentIds: [ME, CLASSMATE], startsAt: at(2 * DAY), endsAt: at(2 * DAY + 60 * MIN) });
    // Ended without an attempt: "Missed". Another class's open exam: hidden.
    await exam('ended', { title: 'Science — Missed Quiz', subjectId: 'sci', startsAt: at(-2 * DAY), endsAt: at(-2 * DAY + 60 * MIN) });
    await exam('other-class', { title: 'Basic 9 Science — Open Quiz', classId: 'b9a', subjectId: 'sci' });
    await setDoc(doc(db, 'notifications', 'b9-only'), { title: 'Basic 9 only', body: 'Not for Basic 6.', audienceType: 'class', audienceValue: 'b9a', kind: 'announcement', createdBy: 'demo-admin', createdAt: at(-MIN), expiresAt: null });
  });
});
after(async () => { await E?.close(); });

const cards = (page) => page.locator('.exam-card__title').allTextContents();

test('dashboard: open exams, coming up, latest results and announcements for this pupil only; larger text for Basic 6', async () => {
  const { context, page, problems } = await E.studentAt('/dashboard', 'Hello');
  await page.locator('.exam-card').first().waitFor();
  assert.deepEqual(await cards(page), ['Basic 6 Mathematics — Class Test 1']);
  const coming = page.locator('.panel', { hasText: 'Coming up' });
  await coming.getByText('Mathematics — Catch-up Test').waitFor();
  await coming.getByText('Basic 6 Mathematics — Class Test 2').waitFor();
  const latest = page.locator('.panel', { hasText: 'My latest results' });
  await latest.getByText('80%').waitFor();
  assert.equal(await latest.locator('li').count(), 2, 'only published results');
  assert.equal(await page.getByText('Unpublished').count(), 0);
  await page.getByText('Mathematics test today').waitFor();
  assert.equal(await page.getByText('Basic 9 only').count(), 0);
  assert.equal(await page.getByText('Resit for one classmate').count(), 0);
  // Age-appropriate layout: Basic 1–6 pupils get 18 px text.
  assert.equal(await page.evaluate(() => document.documentElement.dataset.young), 'true');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('main p, main li')).fontSize), '18px');
  assert.deepEqual(problems, []);
  await context.close();

  // A Basic 9 pupil gets the standard size and sees only Basic 9 exams.
  const older = await E.studentAt('/exams/available', 'Available now', { username: 'BS-2026-0013' });
  await older.page.locator('.exam-card').first().waitFor();
  assert.deepEqual(await cards(older.page), ['Basic 9 Science — Open Quiz']);
  assert.equal(await older.page.evaluate(() => document.documentElement.dataset.young), 'false');
  await older.context.close();
});

test('exam lists and details: available, upcoming, history with states; other pupils’ exams are refused', async () => {
  const { context, page, problems } = await E.studentAt('/exams/upcoming', 'Upcoming');
  await page.locator('.exam-card').first().waitFor();
  assert.deepEqual(await cards(page), ['Mathematics — Catch-up Test', 'Basic 6 Mathematics — Class Test 2']);

  await page.goto(`${E.base}/student/#/exams/history`);
  await page.locator('.exam-card').first().waitFor();
  assert.deepEqual(await cards(page), ['Science — Missed Quiz', 'English — Unpublished Test', 'Mathematics — Week 3 Quiz', 'Science — Plants Test']);
  const card = (title) => page.locator('.exam-card', { hasText: title });
  assert.match(await card('Missed Quiz').textContent(), /Missed/);
  assert.match(await card('Week 3 Quiz').textContent(), /Submitted.*Result: 8 \/ 10 · 80% · Grade A/s);
  assert.doesNotMatch(await card('Unpublished Test').textContent(), /Result/);

  await page.goto(`${E.base}/student/#/exams/available`);
  await page.getByRole('link', { name: 'See details of Basic 6 Mathematics — Class Test 1' }).click();
  await page.locator('main h1', { hasText: 'Class Test 1' }).waitFor();
  await page.getByText('Answer all questions. You have 30 minutes.').waitFor();
  await page.getByText('This examination is open').waitFor();
  const enter = page.locator('main').getByRole('link', { name: 'Start Basic 6 Mathematics — Class Test 1' });
  assert.equal(await enter.getAttribute('href'), '/student/exam.html?id=demo-live');

  await page.goto(`${E.base}/student/#/exams/view/grp-other`);
  await page.locator('main h1', { hasText: 'Examination not found' }).waitFor();

  // Straight to the database: the rules refuse what the screens do not show.
  const res = await inPage(page, `
    const r = {};
    r.otherGroup = (await attempt(f.getDoc(f.doc(db, 'exams', 'grp-other')))).code;
    r.otherClass = (await attempt(f.getDoc(f.doc(db, 'exams', 'other-class')))).code;
    r.listAll = (await attempt(f.getDocs(f.query(f.collection(db, 'exams'), f.where('classId', '==', 'b6a'), f.where('status', '==', 'scheduled'))))).code;
    r.livePaper = (await attempt(f.getDoc(f.doc(db, 'examPapers', 'demo-live')))).code;
    r.liveKey = (await attempt(f.getDoc(f.doc(db, 'answerKeys', 'demo-live')))).code;
    r.classmateAttempt = (await attempt(f.getDoc(f.doc(db, 'attempts', 'p-math_${CLASSMATE}')))).code;
    return r;`);
  assert.deepEqual(res, { otherGroup: 'permission-denied', otherClass: 'permission-denied', listAll: 'permission-denied', livePaper: 'permission-denied', liveKey: 'permission-denied', classmateAttempt: 'permission-denied' });
  assert.deepEqual(problems, []);
  await context.close();
});

test('results: only my published results; released answers are shown, unreleased are not', async () => {
  const { context, page, problems } = await E.studentAt('/results', 'My results');
  await page.locator('tbody tr').first().waitFor();
  const rows = await page.locator('tbody tr').allTextContents();
  assert.equal(rows.length, 2);
  assert.match(rows[0], /Week 3 Quiz.*8 \/ 10.*80%.*A.*Excellent/s);
  assert.match(rows[1], /Plants Test.*4 \/ 10.*40%.*D/s);

  await page.getByRole('link', { name: 'Mathematics — Week 3 Quiz' }).click();
  await page.locator('main h1', { hasText: 'Week 3 Quiz' }).waitFor();
  await page.locator('.result-figure', { hasText: 'Grade' }).getByText('A', { exact: true }).waitFor();
  await page.locator('.review-item').first().waitFor();
  assert.equal(await page.locator('.review-item').count(), 5);
  const q1 = page.locator('.review-item').nth(0);
  assert.equal(await q1.locator('input[type=radio]:checked').count(), 1, 'my answer is filled in');
  await q1.getByText('— correct answer').waitFor();
  assert.match(await q1.textContent(), /Marks: 2 \/ 2/);
  await page.getByText('Good, but show your working.').waitFor();
  assert.equal(await page.locator('.review-item input:not([disabled]), .review-item textarea:not([disabled])').count(), 0, 'read-only');

  await page.goto(`${E.base}/student/#/results/view/p-sci`);
  await page.locator('main h1', { hasText: 'Plants Test' }).waitFor();
  await page.getByText('only if the school releases them').waitFor();
  assert.equal(await page.locator('.review-item').count(), 0);
  await page.getByText('Check the leaf diagram.').waitFor();

  await page.goto(`${E.base}/student/#/results/view/p-unpub`);
  await page.locator('main h1', { hasText: 'Result not available' }).waitFor();

  const res = await inPage(page, `
    const r = {};
    r.classmate = (await attempt(f.getDoc(f.doc(db, 'results', 'p-math_${CLASSMATE}')))).code;
    r.unpublished = (await attempt(f.getDoc(f.doc(db, 'results', 'p-unpub_${ME}')))).code;
    r.listUnfiltered = (await attempt(f.getDocs(f.query(f.collection(db, 'results'), f.where('studentId', '==', '${ME}'))))).code;
    r.keyReleased = (await attempt(f.getDoc(f.doc(db, 'answerKeys', 'p-math')).then((s) => s.exists()))).value;
    r.keyNotReleased = (await attempt(f.getDoc(f.doc(db, 'examPapers', 'p-sci')))).code;
    r.write = (await attempt(f.updateDoc(f.doc(db, 'results', 'p-sci_${ME}'), { totalScore: 10 }))).code;
    return r;`);
  assert.deepEqual(res, { classmate: 'permission-denied', unpublished: 'permission-denied', listUnfiltered: 'permission-denied', keyReleased: true, keyNotReleased: 'permission-denied', write: 'permission-denied' });
  assert.deepEqual(problems, []);
  await context.close();
});

test('subject performance and summary from published results', async () => {
  const { context, page, problems } = await E.studentAt('/results/subjects', 'Subject performance');
  await page.locator('.chart').waitFor();
  const table = await page.getByRole('table', { name: 'Subject performance' }).locator('tbody tr').allTextContents();
  assert.equal(table.length, 2);
  assert.match(table[0], /Mathematics.*1.*80\.0%.*80%.*80%.*A/s);
  assert.match(table[1], /Science.*1.*40\.0%.*D/s);
  assert.equal(await page.locator('.chart__row', { hasText: 'Mathematics' }).getAttribute('aria-label'), 'Mathematics: 80.0%. 1 examination. Best 80%');

  await page.goto(`${E.base}/student/#/results/summary`);
  await page.locator('.stat').first().waitFor();
  const stat = (label) => page.locator('.stat', { hasText: label }).locator('.stat__value').textContent();
  assert.equal(await stat('Examinations'), '2');
  assert.equal(await stat('Overall average'), '60.0%');
  assert.equal(await stat('Best subject'), 'Mathematics');
  assert.equal(await stat('Needs most practice'), 'Science');
  await page.emulateMedia({ media: 'print' });
  assert.match(await page.locator('.print-only').first().innerText(), new RegExp(`Results summary[\\s\\S]*${ME}[\\s\\S]*Basic 6 A`));
  await page.emulateMedia({ media: 'screen' });
  assert.deepEqual(problems, []);
  await context.close();
});

test('profile is read-only and shows the pupil’s own school details', async () => {
  const { context, page, problems } = await E.studentAt('/settings/profile', 'Profile');
  await page.locator('.details').waitFor();
  const text = await page.locator('.details').innerText();
  assert.match(text, new RegExp(`Admission number\\s+${ME}`));
  assert.match(text, /Class\s+Basic 6 A/);
  assert.match(text, /Sign-in name\s+bs-2026-0007/);
  assert.equal(await page.locator('main input, main textarea').count(), 0);
  await page.getByRole('link', { name: 'Change my password' }).click();
  await page.locator('main h1', { hasText: 'Change password' }).waitFor();
  // A pupil cannot change their own name, class or role in the database either.
  const res = await inPage(page, `
    const me = f.doc(db, 'users', auth.currentUser.uid);
    return [(await attempt(f.updateDoc(me, { classId: 'b9a', updatedAt: f.serverTimestamp() }))).code,
            (await attempt(f.updateDoc(me, { role: 'admin', updatedAt: f.serverTimestamp() }))).code,
            (await attempt(f.updateDoc(f.doc(db, 'students', '${ME}'), { currentClassId: 'b9a' }))).code];`);
  assert.deepEqual(res, ['permission-denied', 'permission-denied', 'permission-denied']);
  assert.deepEqual(problems, []);
  await context.close();
});

test('phone layout and accessibility: no sideways scrolling, 44 px targets, no serious axe violations', async () => {
  const { context, page, problems } = await E.studentAt('/dashboard', 'Hello', { bypassCSP: true, viewport: { width: 360, height: 740 } });
  for (const [route, ready] of [['/dashboard', '.exam-card'], ['/exams/available', '.exam-card'], ['/exams/upcoming', '.exam-card'], ['/exams/history', '.exam-card'],
    ['/exams/view/demo-live', '.details'], ['/results', 'tbody tr'], ['/results/view/p-math', '.review-item'], ['/results/view/p-sci', 'main table'],
    ['/results/subjects', '.chart'], ['/results/summary', '.stat'], ['/settings/profile', '.details'], ['/settings/password', 'form']]) {
    await page.goto(`${E.base}/student/#${route}`);
    await page.locator(ready).first().waitFor();
    assert.deepEqual(await axeViolations(page), [], route);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(wide, false, `no sideways scrolling on ${route}`);
    const small = await page.evaluate(() => [...document.querySelectorAll('main .btn, main .select, main .input')]
      .filter((el) => el.offsetParent && el.getBoundingClientRect().height < 43.5).map((el) => el.textContent.trim() || el.className));
    assert.deepEqual(small, [], `touch targets on ${route}`);
  }
  assert.deepEqual(problems, []);
  await context.close();
});
