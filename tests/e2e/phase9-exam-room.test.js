// Phase 9 acceptance: the examination engine (exam room, autosave, recovery, deadline, monitoring).
// Real browser, real Security Rules, Auth + Firestore emulators, fictional data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import { startE2E, inPage, axeViolations } from '../helpers/e2e.js';
import { normaliseQuestion, compileExam, paperLeaks } from '../../public/js/core/questions.js';

let E;
const MIN = 60_000;
const at = (offset) => Timestamp.fromMillis(Date.now() + offset);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const roomUrl = (id) => `${E.base}/student/exam.html?id=${encodeURIComponent(id)}`;

const base = { subjectId: 'math', level: 6, status: 'ready', marks: 1 };
const QUESTIONS = [
  { id: 'a1', ...base, type: 'mcq', stem: 'Which animal is the largest?', options: [{ id: 'o1', text: 'Elephant' }, { id: 'o2', text: 'Goat' }, { id: 'o3', text: 'Cat' }], correct: 'o1' },
  { id: 'a2', ...base, type: 'true_false', stem: 'Accra is in Ghana.', correct: 'true' },
  { id: 'a3', ...base, type: 'multi_response', stem: 'Which are even?', options: [{ id: 'o1', text: 'Two' }, { id: 'o2', text: 'Three' }, { id: 'o3', text: 'Four' }], correct: ['o1', 'o3'], marks: 2 },
  { id: 'a4', ...base, type: 'fill_blank', stem: 'Five and ___ make ten; ten and ___ make twenty.', correct: [{ accepted: ['five', '5'] }, { accepted: ['ten', '10'] }], marks: 2 },
  { id: 'a5', ...base, type: 'matching', stem: 'Match the numbers.', pairs: [{ left: 'One', right: '1' }, { left: 'Two', right: '2' }, { left: 'Three', right: '3' }], marks: 3 },
  { id: 'a6', ...base, type: 'short_answer', stem: 'Name the shape with three sides.', acceptedAnswers: ['triangle'] },
  { id: 'a7', ...base, type: 'theory', stem: 'Explain how you share 12 mangoes among 3 friends.', markingGuide: '12 ÷ 3 = 4 each', marks: 3 },
  { id: 'a8', ...base, type: 'mcq', stem: 'What colour is the dot in the picture?', mediaId: 'm-dot', options: [{ id: 'o1', text: 'Black' }, { id: 'o2', text: 'Red' }], correct: 'o1' },
].map(({ id, ...q }) => ({ id, ...normaliseQuestion(q) }));

before(async () => {
  E = await startE2E();
  await E.asOwner(async (db) => {
    const live = (await getDoc(doc(db, 'exams', 'demo-live'))).data();
    const { paper, key, totalMarks, questionCount } = compileExam(QUESTIONS);
    assert.deepEqual(paperLeaks(paper), []);
    await setDoc(doc(db, 'media', 'm-dot'), { dataUrl: PNG, alt: 'A black dot', width: 1, height: 1, bytes: 68, ownerUid: 'demo-teacher-1', createdAt: at(0) });
    await setDoc(doc(db, 'exams', 'all-types'), { ...live, title: 'Basic 6 — Every Question Type', totalMarks, questionCount, shuffleOptions: true });
    await setDoc(doc(db, 'examPapers', 'all-types'), { ...paper, updatedAt: at(0) });
    await setDoc(doc(db, 'answerKeys', 'all-types'), { keys: key, updatedAt: at(0) });
    // Closes 75 s from now: the pupil's time runs out at the window close.
    await setDoc(doc(db, 'exams', 'short'), { ...live, title: 'Basic 6 — Very Short Quiz', startsAt: at(-MIN), endsAt: at(75_000) });
    await setDoc(doc(db, 'examPapers', 'short'), (await getDoc(doc(db, 'examPapers', 'demo-live'))).data());
    // An attempt whose time ran out 10 minutes ago and was never handed in.
    await setDoc(doc(db, 'attempts', 'demo-live_BS-2026-0008'), {
      examId: 'demo-live', studentId: 'BS-2026-0008', uid: 'demo-student-8', classId: 'b6a', teacherUid: 'demo-teacher-1', status: 'in_progress',
      startedAt: at(-40 * MIN), lastSavedAt: at(-11 * MIN), answers: { q1: 'a' }, flagged: [], questionOrder: [], saveCount: 3, submittedAt: null, focusLossCount: 1, clientInfo: {},
    });
  });
});
after(async () => { await E?.close(); });

async function openRoom(username, examId, opts = {}) {
  const c = await E.studentAt('/exams/available', 'Available now', { username, ...opts });
  await c.page.goto(roomUrl(examId));
  return c;
}
async function start(page) {
  await page.getByRole('button', { name: 'Start the examination' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Start', exact: true }).click();
  await page.locator('.qv').waitFor();
}
/** Polls the emulator until `check(doc)` holds (the UI shows local writes before the server confirms them). */
async function serverHas(path, check, timeout = 15_000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) { last = await E.read(path); if (last && check(last)) return last; await new Promise((r) => setTimeout(r, 250)); }
  assert.fail(`${path} never matched: ${JSON.stringify(last)}`);
}
const savedOnServer = async (page) => page.locator('#save-status[data-state="saved"]').waitFor({ timeout: 20_000 });

test('every question type is answered, saved, survives a reload, and is handed in exactly once', async () => {
  const { context, page, problems } = await openRoom('BS-2026-0009', 'all-types');
  await page.locator('h1', { hasText: 'Every Question Type' }).waitFor();
  await page.getByText('8 (14 marks)').waitFor();
  await start(page);
  assert.match(await page.locator('#exam-timer').textContent(), /^(29|30):\d\d$/);
  const next = () => page.getByRole('button', { name: 'Next' }).click();

  await page.getByLabel('Elephant').check(); await next();
  await page.getByLabel('True', { exact: true }).check(); await next();
  await page.getByLabel('Two').check(); await page.getByLabel('Four').check(); await next();
  await page.getByLabel('Blank 1 of 2').fill('five'); await page.getByLabel('Blank 2 of 2').fill('10'); await next();
  await page.getByLabel('One', { exact: true }).selectOption({ label: '1' });
  await page.getByLabel('Two', { exact: true }).selectOption({ label: '2' });
  await next();
  // Reload in the middle: answers so far come back from the server (or this device).
  await savedOnServer(page);
  await page.reload();
  await page.locator('.qv').waitFor();
  assert.match(await page.locator('.qv__number').textContent(), /Question 6/, 'resumes at the last question');
  assert.equal(await page.getByRole('button', { name: /^Question 5, answered/ }).count(), 1);
  await page.getByLabel('Name the shape with three sides.').fill('Triangle'); await next();
  await page.getByLabel('Explain how you share 12 mangoes among 3 friends.').fill('Give each friend 4 mangoes because 12 ÷ 3 = 4.');
  await page.getByRole('button', { name: 'Flag for review' }).click();
  await next();
  await page.getByRole('img', { name: 'A black dot' }).first().waitFor();
  await page.getByRole('button', { name: /Show the picture larger/ }).click();
  await page.getByRole('dialog', { name: 'Picture' }).waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel('Black', { exact: true }).check();
  await page.keyboard.press('Alt+P');
  assert.match(await page.locator('.qv__number').textContent(), /Question 7/, 'keyboard shortcut');

  await page.getByRole('button', { name: 'Review and hand in' }).first().click();
  await page.getByText('You can still go back.').waitFor();
  assert.match(await page.locator('.review-checklist').innerText(), /Question 7\s+Answered\s+Flagged/);
  await page.getByRole('button', { name: 'Hand in', exact: true }).click();
  await page.getByRole('dialog').getByText('0 questions not answered and 1 flagged').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: 'Hand in', exact: true }).click();
  await page.locator('h1', { hasText: 'Handed in' }).waitFor();
  await page.locator('.exam-ref').waitFor();

  const a = await E.read('attempts/all-types_BS-2026-0009');
  assert.equal(a.status, 'submitted');
  assert.deepEqual(a.answers, {
    a1: 'o1', a2: 'true', a3: ['o1', 'o3'], a4: ['five', '10'], a5: { l1: 'r1', l2: 'r2' },
    a6: 'Triangle', a7: 'Give each friend 4 mangoes because 12 ÷ 3 = 4.', a8: 'o1',
  });
  assert.deepEqual(a.flagged, ['a7']);
  assert.equal(a.submittedAt.toMillis(), a.lastSavedAt.toMillis());
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), 'bsems.exam.all-types_BS-2026-0009'), null, 'device copy removed after hand-in');

  // Coming back shows the hand-in, not a second attempt; the rules refuse both a new start and a resubmission.
  await page.goto(roomUrl('all-types'));
  await page.locator('h1', { hasText: 'Handed in' }).waitFor();
  const res = await inPage(page, `
    const ref = f.doc(db, 'attempts', 'all-types_BS-2026-0009');
    const again = await attempt(f.setDoc(ref, { examId: 'all-types', studentId: 'BS-2026-0009', uid: auth.currentUser.uid, classId: 'b6a', teacherUid: 'demo-teacher-1',
      status: 'in_progress', startedAt: f.serverTimestamp(), lastSavedAt: f.serverTimestamp(), answers: {}, flagged: [], questionOrder: [], saveCount: 0, submittedAt: null, focusLossCount: 0, clientInfo: {} }));
    const resubmit = await attempt(f.updateDoc(ref, { answers: { a1: 'o2' }, saveCount: 99, lastSavedAt: f.serverTimestamp(), status: 'submitted', submittedAt: f.serverTimestamp() }));
    const key = await attempt(f.getDoc(f.doc(db, 'answerKeys', 'all-types')));
    return [again.code, resubmit.code, key.code];`);
  assert.deepEqual(res, ['permission-denied', 'permission-denied', 'permission-denied']);
  assert.deepEqual(problems, []);
  await context.close();
});

test('offline: answers are kept on the device and saved when the connection returns; a closed tab recovers them', async () => {
  const { context, page, problems } = await openRoom('BS-2026-0010', 'demo-live');
  await start(page);
  await page.getByLabel('36').check();
  await page.getByRole('button', { name: 'Next' }).click();
  await savedOnServer(page);

  await context.setOffline(true);
  await page.evaluate(() => dispatchEvent(new Event('offline')));
  await page.getByLabel('False', { exact: true }).check();
  await page.locator('#save-status', { hasText: 'Offline — your answers are kept on this device' }).waitFor();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Blank 1 of 1').fill('25');
  const journal = JSON.parse(await page.evaluate(() => localStorage.getItem('bsems.exam.demo-live_BS-2026-0010')));
  assert.deepEqual([journal.answers.q2, journal.answers.q3, journal.dirty], ['false', ['25'], true]);
  assert.equal((await E.read('attempts/demo-live_BS-2026-0010')).answers.q2, undefined, 'nothing reached the server while offline');

  await context.setOffline(false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await page.getByRole('button', { name: 'Next' }).click();
  await savedOnServer(page);
  const saved = (await E.read('attempts/demo-live_BS-2026-0010')).answers;
  assert.deepEqual([saved.q1, saved.q2, saved.q3], ['a', 'false', ['25']]);

  // Offline again, answer, then the tab is closed before anything is sent.
  await context.setOffline(true);
  await page.evaluate(() => dispatchEvent(new Event('offline')));
  await page.getByLabel('Name the shape with six equal sides.').fill('hexagon');
  await page.close({ runBeforeUnload: false });
  await context.setOffline(false);
  // A new tab needs a new sign-in (sessions are per tab unless "Keep me signed in" was ticked).
  const again = await context.newPage();
  await E.login(again, 'BS-2026-0010');
  await again.waitForURL('**/student/**');
  await again.goto(roomUrl('demo-live'));
  await again.locator('.qv').waitFor();
  assert.match(await again.locator('.qv__number').textContent(), /Question 4/);
  assert.equal(await again.getByLabel('Name the shape with six equal sides.').inputValue(), 'hexagon');
  await again.locator('#save-status[data-state="saved"]').waitFor({ timeout: 20_000 });
  assert.equal((await E.read('attempts/demo-live_BS-2026-0010')).answers.q4, 'hexagon');
  // Offline noise only: failed requests, and the Firebase SDK's connectivity probe image, which the strict CSP blocks (harmless).
  assert.deepEqual(problems.filter((p) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource|net::|www\.google\.com\/images\/cleardot\.gif/.test(p)), []);
  await context.close();
});

test('the timer follows server time even when the device clock is 25 minutes slow', async () => {
  const c = await E.openContext();
  await E.login(c.page, 'BS-2026-0011');
  await c.page.waitForURL('**/student/**');
  // Shift this device's clock back by 25 minutes for every page from now on.
  await c.context.addInitScript(() => {
    const SKEW = -25 * 60_000;
    const RealDate = Date;
    class SkewedDate extends RealDate {
      constructor(...args) { if (args.length) super(...args); else super(RealDate.now() + SKEW); }
      static now() { return RealDate.now() + SKEW; }
    }
    globalThis.Date = SkewedDate;
  });
  await c.page.goto(roomUrl('demo-live'));
  await start(c.page);
  const shown = await c.page.locator('#exam-timer').textContent();
  assert.match(shown, /^(29|30):\d\d$/, `timer shows ${shown}, not about 55 minutes`);
  assert.equal(await c.page.evaluate(() => new Date().getTime() < performance.timeOrigin + performance.now() - 20 * 60_000), true, 'the clock really is skewed');
  await c.context.close();
});

test('time runs out: answers are handed in automatically at the deadline; late saves are refused', async () => {
  const { context, page, problems } = await openRoom('BS-2026-0012', 'short');
  await start(page);
  const shown = await page.locator('#exam-timer').textContent();
  assert.match(shown, /^[01]:\d\d$/, `window closes in about a minute (${shown})`);
  await page.getByLabel('36').check();
  await page.locator('h1', { hasText: 'Handed in' }).waitFor({ timeout: 110_000 });
  await page.getByText('Time is up, so your answers were handed in for you.').waitFor();
  const a = await E.read('attempts/short_BS-2026-0012');
  assert.deepEqual([a.status, a.answers.q1], ['submitted', 'a']);
  assert.ok(a.submittedAt.toMillis() <= (await E.read('exams/short')).endsAt.toMillis() + 60_000);
  assert.deepEqual(problems, []);
  await context.close();

  // A pupil whose time ran out long ago (never handed in) cannot save any more.
  const late = await openRoom('BS-2026-0008', 'demo-live');
  await late.page.locator('h1', { hasText: 'Time is up' }).waitFor();
  const res = await inPage(late.page, `return (await attempt(f.updateDoc(f.doc(db, 'attempts', 'demo-live_BS-2026-0008'), { answers: { q1: 'b' }, saveCount: 4, lastSavedAt: f.serverTimestamp(), status: 'in_progress', submittedAt: null }))).code;`);
  assert.equal(res, 'permission-denied');
  assert.deepEqual((await E.read('attempts/demo-live_BS-2026-0008')).answers, { q1: 'a' });
  await late.context.close();
});

test('teacher live monitoring: own exam only, statuses, pause, close an expired attempt', async () => {
  const { context, page, problems } = await E.teacherAt('/exams/manage', 'Manage examinations');
  await page.getByRole('link', { name: 'Monitor Basic 6 Mathematics — Class Test 1' }).click();
  await page.locator('main h1', { hasText: 'Class Test 1' }).waitFor();
  const r = (id) => page.locator('tbody tr', { hasText: id });
  await r('BS-2026-0010').getByText('Writing').waitFor();
  assert.match(await r('BS-2026-0008').textContent(), /Writing.*1 of 5.*Time up.*1/s);
  assert.match(await r('BS-2026-0007').textContent(), /Not started/);
  await page.getByRole('button', { name: 'Pause live updates' }).click();
  await page.getByText('Live updates paused.').waitFor();
  await page.getByRole('button', { name: 'Resume live updates' }).click();
  await page.getByText('Updating automatically.').waitFor();
  await page.getByRole('button', { name: /^Close attempt of .*/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close attempt', exact: true }).click();
  await r('BS-2026-0008').getByText('Time ran out').waitFor();
  const closed = await serverHas('attempts/demo-live_BS-2026-0008', (d) => d.status === 'timed_out');
  assert.deepEqual([closed.status, closed.closedBy, closed.answers], ['timed_out', 'demo-teacher-1', { q1: 'a' }]);
  assert.deepEqual(problems, []);
  await context.close();

  const other = await E.teacherAt('/exams/monitor/demo-live', 'Examination not found', { email: 'y.asare@demo.bsems.test' });
  const denied = await inPage(other.page, `return (await attempt(f.getDocs(f.query(f.collection(db, 'attempts'), f.where('examId', '==', 'demo-live'), f.where('teacherUid', '==', 'demo-teacher-1'))))).code;`);
  assert.equal(denied, 'permission-denied');
  await other.context.close();
});

test('exam room on a phone: no sideways scrolling, 44 px targets, no serious axe violations', async () => {
  const { context, page, problems } = await openRoom('BS-2026-0011', 'all-types', { bypassCSP: true, viewport: { width: 360, height: 740 } });
  const check = async (label) => {
    assert.deepEqual(await axeViolations(page), [], label);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, `no sideways scrolling: ${label}`);
    const small = await page.evaluate(() => [...document.querySelectorAll('main .btn, main .select, main .input, main .exam-palette__btn, main .qv__choice')]
      .filter((el) => el.offsetParent && el.getBoundingClientRect().height < 43.5).map((el) => el.textContent.trim() || el.className));
    assert.deepEqual(small, [], `touch targets: ${label}`);
  };
  await page.locator('h1', { hasText: 'Every Question Type' }).waitFor();
  await check('ready');
  await start(page);
  await check('question 1');
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next' }).click();
  await page.locator('.qv__number', { hasText: 'Question 5' }).waitFor();
  await check('matching');
  await context.setOffline(true);
  await page.evaluate(() => dispatchEvent(new Event('offline')));
  await page.locator('#save-status[data-state="offline"]').waitFor();
  assert.ok(await page.locator('#exam-timer').evaluate((el) => el.getBoundingClientRect().right <= innerWidth), 'timer stays on screen while offline');
  await check('offline');
  await context.setOffline(false);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await page.getByRole('button', { name: 'Review and hand in' }).first().click();
  await page.locator('.review-checklist').waitFor();
  await check('review');
  assert.deepEqual(problems.filter((p) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource|net::|www\.google\.com\/images\/cleardot\.gif/.test(p)), []);
  await context.close();
});
