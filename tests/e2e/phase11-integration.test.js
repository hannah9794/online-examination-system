// Phase 11 integration: one examination's whole life through every portal, using only the UI,
// and a crawl of every page each role can open (desktop and phone), checking for errors,
// sideways scrolling and serious accessibility problems.
// Real browser, real Security Rules, Auth + Firestore emulators, fictional data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { startE2E, axeViolations, row } from '../helpers/e2e.js';

let E;
const TITLE = 'Basic 6 Mathematics — Integration Journey';
const confirm = (page, label) => page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
const dialogGone = (page) => page.getByRole('dialog').waitFor({ state: 'detached' });
const minuteNow = (offsetMin = 0) => new Date(Math.floor(Date.now() / 60_000) * 60_000 + offsetMin * 60_000).toISOString().slice(0, 16); // Ghana time is GMT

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

before(async () => { E = await startE2E(); });
after(async () => { await E?.close(); });

test('journey: question bank → examination → approval → sitting → marking → approval → published result', async () => {
  // 1. The teacher writes two questions.
  const t = await E.teacherAt('/exams/questions/new', 'New question');
  let p = t.page;
  await p.getByLabel('Marks').fill('2');
  await p.getByLabel('Question', { exact: true }).fill('Journey: what is 9 + 6?');
  for (const [i, x] of ['15', '16', '14', '17'].entries()) await p.getByLabel(`Option ${i + 1}`, { exact: true }).fill(x);
  await p.getByLabel('Option 1 is correct').check();
  await p.locator('#q-level').selectOption('6');
  await p.getByRole('button', { name: 'Save and write another' }).click();
  await p.waitForFunction(() => document.querySelector('#q-stem')?.value === '');
  await p.getByLabel('Question type').selectOption('theory');
  await p.getByLabel('Question', { exact: true }).fill('Journey: explain how you would add 9 and 6.');
  await p.locator('#guide').fill('Counts on from 9, or makes ten first (3 marks).');
  await p.getByLabel('Marks').fill('3');
  await p.locator('#q-level').selectOption('6');
  await p.getByRole('button', { name: 'Save question', exact: true }).click();
  await p.locator('main h1', { hasText: 'Question bank' }).waitFor();

  // 2. …builds an examination from them and asks for a time.
  await p.goto(`${E.base}/teacher/#/exams/new`);
  await p.locator('#x-cs').selectOption('b6a|math');
  await p.getByLabel('Title').fill(TITLE);
  await p.getByLabel('Duration (minutes)').fill('20');
  await p.getByRole('button', { name: /^Add: Journey: what is 9/ }).click();
  await p.getByRole('button', { name: /^Add: Journey: explain/ }).click();
  await p.getByText('2 questions').waitFor();
  const day = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
  await p.locator('#x-start').fill(`${day}T09:00`);
  await p.locator('#x-end').fill(`${day}T10:00`);
  await p.getByRole('button', { name: 'Submit for approval' }).click();
  await confirm(p, 'Submit');
  await p.waitForURL(/#\/exams\/requests/);
  const examId = await E.asOwner(async (db) => (await getDocs(query(collection(db, 'exams'), where('title', '==', TITLE)))).docs[0].id);
  assert.equal((await E.read(`exams/${examId}`)).status, 'submitted');
  assert.deepEqual(t.problems, []);
  await t.context.close();

  // 3. The administrator approves it and opens it now, for an hour.
  const a = await E.adminAt('/exams/approvals', 'Examination approvals');
  await a.page.getByRole("link", { name: `Open ${TITLE}`, exact: true }).click();
  await a.page.locator('main h1', { hasText: TITLE }).waitFor();
  await a.page.getByRole('button', { name: 'Approve and schedule' }).click();
  await a.page.getByRole('dialog').locator('input[name="startsAt"]').fill(minuteNow(0));
  await a.page.getByRole('dialog').locator('input[name="endsAt"]').fill(minuteNow(60));
  await confirm(a.page, 'Schedule');
  await dialogGone(a.page);
  await eventually(async () => (await E.read(`exams/${examId}`)).status, 'scheduled');

  // 4. A pupil sits it.
  const s = await E.studentAt('/exams/available', 'Available now');
  p = s.page;
  await p.getByRole('link', { name: `Start ${TITLE}` }).click();
  await p.getByRole('button', { name: 'Start the examination' }).click();
  await confirm(p, 'Start');
  await p.locator('.qv').waitFor();
  const firstIsMcq = (await p.locator('.qv__stem').first().textContent()).includes('9 + 6');
  const answerMcq = async () => p.getByLabel('15', { exact: true }).check();
  const answerTheory = async () => p.getByLabel('Journey: explain how you would add 9 and 6.').fill('I count on six from nine: 10, 11, 12, 13, 14, 15.');
  if (firstIsMcq) { await answerMcq(); await p.getByRole('button', { name: 'Next' }).click(); await answerTheory(); }
  else { await answerTheory(); await p.getByRole('button', { name: 'Next' }).click(); await answerMcq(); }
  await p.getByRole('button', { name: 'Review and hand in' }).first().click();
  await p.getByText('You have answered every question.').waitFor();
  await p.getByRole('button', { name: 'Hand in', exact: true }).click();
  await confirm(p, 'Hand in');
  await p.locator('h1', { hasText: 'Handed in' }).waitFor();

  // 5. The administrator closes it early (no one else is sitting it today).
  await a.page.reload();
  await a.page.getByRole('button', { name: 'Close early' }).click();
  await confirm(a.page, 'Close examination');
  await eventually(async () => (await E.read(`exams/${examId}`)).status, 'closed');

  // 6. The teacher marks: automatic marking, then the theory answer, then submits.
  const m = await E.teacherAt(`/exams/submissions/${examId}`, TITLE);
  p = m.page;
  await p.getByRole('button', { name: 'Start marking' }).click();
  await confirm(p, 'Start marking');
  await p.getByRole('button', { name: 'Run automatic marking' }).click();
  await p.getByText('1 paper marked, 5 absent.', { exact: false }).first().waitFor();
  await p.getByRole('link', { name: 'Start manual marking' }).click();
  await p.locator('main h1', { hasText: 'Marking: Kojo Agyeman' }).waitFor();
  const theoryNo = firstIsMcq ? 2 : 1;
  await p.getByLabel(`Marks for question ${theoryNo}`).fill('2.5');
  await p.locator('input[id^="comment-"]').nth(theoryNo - 1).fill('Clear counting on. Try making ten first next time.');
  await p.getByRole('button', { name: /^Save/ }).first().click();
  await p.locator('main h1', { hasText: TITLE }).waitFor();
  await p.getByRole('button', { name: 'Submit for approval' }).click();
  await confirm(p, 'Submit for approval');
  await eventually(async () => (await E.read(`exams/${examId}`)).resultStatus, 'submitted');
  assert.deepEqual(m.problems, []);
  await m.context.close();

  // 7. The administrator approves and publishes.
  await a.page.goto(`${E.base}/admin/#/results/exam/${examId}`);
  await a.page.locator('main h1', { hasText: `Results: ${TITLE}` }).waitFor();
  await row(a.page, 'BS-2026-0007').getByText('4.5').waitFor();
  await a.page.getByRole('button', { name: 'Approve results' }).click();
  await confirm(a.page, 'Approve');
  await a.page.getByRole('button', { name: 'Publish' }).click();
  await confirm(a.page, 'Publish results');
  await dialogGone(a.page);
  await eventually(async () => (await E.read(`results/${examId}_BS-2026-0007`)).published, true);
  assert.deepEqual(a.problems, []);
  await a.context.close();

  // 8. The pupil sees the result on the dashboard and in full.
  await s.page.goto(`${E.base}/student/#/dashboard`);
  await s.page.getByRole('link', { name: `View result of ${TITLE}` }).click();
  await s.page.locator('main h1', { hasText: TITLE }).waitFor();
  await s.page.getByText('4.5 / 5').first().waitFor();
  await s.page.getByText('Clear counting on. Try making ten first next time.').waitFor();
  assert.deepEqual(s.problems, []);
  await s.context.close();

  // The whole life is in the audit log.
  const actions = await E.asOwner(async (db) => (await getDocs(query(collection(db, 'auditLogs'), where('targetId', '==', examId)))).docs.map((d) => d.data().action).sort());
  for (const x of ['exam.schedule', 'exam.close', 'result.auto_mark', 'result.submit', 'result.approve', 'result.publish']) assert.ok(actions.includes(x), `${x} in ${actions}`);
  const r = await E.read(`results/${examId}_BS-2026-0007`);
  assert.deepEqual([r.autoScore, r.manualScore, r.totalScore, r.maxScore, r.percentage, r.status], [2, 2.5, 4.5, 5, 90, 'final']);
});

// ------------------------------------------------------------------ every page, every role

const ROLES = [
  ['admin', (opts) => E.adminAt('/dashboard', null, opts)],
  ['teacher', (opts) => E.teacherAt('/dashboard', null, opts)],
  ['student', (opts) => E.studentAt('/dashboard', null, opts)],
];

for (const [role, open] of ROLES) {
  test(`crawl: every ${role} page loads without errors, fits a phone and passes axe`, async () => {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 360, height: 740 }]) {
      const { context, page, problems } = await open({ bypassCSP: true, viewport });
      await page.locator('main h1').first().waitFor();
      const links = await page.evaluate(() => [...new Set([...document.querySelectorAll('#sidebar a[href^="#/"]')].map((a) => a.getAttribute('href')))]);
      assert.ok(links.length >= (role === 'student' ? 6 : 10), `${role}: ${links.length} links`);
      const failures = [];
      for (const href of links) {
        await page.goto(`${E.base}/${role}/${href}`);
        await page.locator('main h1').first().waitFor();
        await page.waitForFunction(() => !document.querySelector('main .loading'), null, { timeout: 15_000 }).catch(() => failures.push(`${href}: still loading`));
        const h1 = (await page.locator('main h1').first().textContent()).trim();
        if (/not found|went wrong|could not/i.test(h1)) failures.push(`${href}: "${h1}"`);
        if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) failures.push(`${href}: sideways scrolling at ${viewport.width}px`);
        if (viewport.width === 1280 || role === 'student') {
          const v = await axeViolations(page);
          if (v.length) failures.push(`${href}: axe ${JSON.stringify(v)}`);
        }
      }
      assert.deepEqual(failures, [], `${role} at ${viewport.width}px`);
      assert.deepEqual(problems, [], `${role} console at ${viewport.width}px`);
      await context.close();
    }
  });
}

test('free-tier usage page: allowances, examination estimate and document counts', async () => {
  const { context, page, problems } = await E.adminAt('/settings/usage', 'Free-tier usage');
  await page.getByText('50,000 document reads per day').waitFor();
  await page.getByText(/running on the local emulator/).waitFor();
  // Default estimate: 40 pupils, 30 minutes, 30 questions, 15-second autosave → 6,130 writes.
  await page.getByText(/^6,130 — 30\.7% of the daily 20,000$/).waitFor();
  await page.getByText('This fits comfortably in one day’s free allowance.').waitFor();
  await page.getByLabel('Pupils sitting').fill('300');
  await page.getByLabel('Length (minutes)').fill('90');
  await page.getByText(/could use up the day’s free allowance/).waitFor();
  await page.getByRole('button', { name: 'Count documents' }).click();
  const students = page.getByRole('row', { name: /^Pupil records/ });
  await students.waitFor();
  const n = await E.asOwner(async (db) => (await getDocs(collection(db, 'students'))).size);
  assert.equal((await students.locator('td').textContent()).trim(), String(n));
  await page.getByRole('row', { name: /^Pictures \(stored size\)/ }).getByText(/MiB of 1024 MiB/).waitFor();
  assert.deepEqual(problems, []);
  await context.close();
});
