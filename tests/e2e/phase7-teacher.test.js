// Phase 7 acceptance: the teacher portal.
// Real browser, real Security Rules, Auth + Firestore emulators, fictional data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { startE2E, inPage, axeViolations, row } from '../helpers/e2e.js';
import { paperLeaks } from '../../public/js/core/questions.js';

let E;
before(async () => { E = await startE2E(); });
after(async () => { await E?.close(); });

const confirm = (page, label) => page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
const myQuestions = (uid) => E.asOwner(async (db) => (await getDocs(query(collection(db, 'questions'), where('ownerUid', '==', uid)))).docs.map((d) => ({ id: d.id, ...d.data() })));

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

/** A real PNG (w × h, coloured stripes) written to a temp file. */
async function pngFile(w = 1600, h = 900) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * (w * 3 + 1) + 1 + x * 3;
    raw[i] = (x * 7) % 256; raw[i + 1] = (y * 3) % 256; raw[i + 2] = ((x + y) * 5) % 256;
  }
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  const file = join(tmpdir(), `bsems-test-${Date.now()}.png`);
  await writeFile(file, png);
  return file;
}

// ------------------------------------------------------------------ question bank

test('question editor: every question type is saved in the right shape; validation explains problems', async () => {
  const { context, page, problems } = await E.teacherAt('/exams/questions/new', 'New question');
  const p = page;
  const stem = p.getByLabel('Question', { exact: true });
  const saveAnother = async () => { await p.locator('#q-level').selectOption('6'); await p.getByRole('button', { name: 'Save and write another' }).click(); };
  const waitFresh = () => p.waitForFunction(() => document.querySelector('#q-stem')?.value === '' && document.querySelector('#q-type')?.value === 'mcq');

  // Multiple choice: the correct option is required.
  await p.getByLabel('Marks').fill('2');
  await stem.fill('Which number is a multiple of 7?');
  for (const [i, t] of ['14', '15', '16', '17'].entries()) await p.getByLabel(`Option ${i + 1}`, { exact: true }).fill(t);
  await saveAnother();
  await p.getByText('Mark the correct option.').waitFor();
  await p.getByLabel('Option 1 is correct').check();
  await p.getByLabel('Topic (optional)').fill('Multiples');
  await saveAnother(); await waitFresh();

  // Multiple response with part marks.
  await p.getByLabel('Question type').selectOption('multi_response');
  await stem.fill('Which of these are even numbers?');
  for (const [i, t] of ['2', '3', '8', '9'].entries()) await p.getByLabel(`Option ${i + 1}`, { exact: true }).fill(t);
  await p.getByLabel('Option 1 is correct').check();
  await p.getByLabel('Option 3 is correct').check();
  await p.getByLabel(/Give part marks/).check();
  await saveAnother(); await waitFresh();

  // True or false.
  await p.getByLabel('Question type').selectOption('true_false');
  await stem.fill('A square has four equal sides.');
  await p.locator('form').getByLabel('True', { exact: true }).check();
  await saveAnother(); await waitFresh();

  // Fill in the blank with two blanks.
  await p.getByLabel('Question type').selectOption('fill_blank');
  await stem.fill('Ten tens make one ___ and ten hundreds make one ___.');
  await p.getByLabel('Accepted answers for blank 1').fill('hundred\n100');
  await p.getByLabel('Accepted answers for blank 2').fill('thousand\n1000');
  await saveAnother(); await waitFresh();

  // Matching.
  await p.getByLabel('Question type').selectOption('matching');
  await stem.fill('Match each shape to its number of sides.');
  for (const [i, [l, r]] of [['Triangle', '3'], ['Square', '4'], ['Pentagon', '5']].entries()) {
    await p.getByLabel(`Item ${i + 1}`, { exact: true }).fill(l);
    await p.getByLabel(`Match for item ${i + 1}`).fill(r);
  }
  await saveAnother(); await waitFresh();

  // Short answer.
  await p.getByLabel('Question type').selectOption('short_answer');
  await stem.fill('What do we call a shape with eight sides?');
  await p.getByLabel('Expected answers').fill('octagon\nan octagon');
  await saveAnother(); await waitFresh();

  // Theory needs a marking guide.
  await p.getByLabel('Question type').selectOption('theory');
  await stem.fill('Explain how you would check that 7 × 8 = 56.');
  await saveAnother();
  await p.getByText('Write a marking guide for the teacher who marks this question.').waitFor();
  await p.locator('#guide').fill('Uses repeated addition or division (2 marks); correct check (1 mark).');
  await p.getByLabel('Marks').fill('3');
  await saveAnother(); await waitFresh();

  // Image-based (multiple choice with a picture): re-encoded, alt text required.
  await p.getByLabel('Question type').selectOption('mcq');
  await stem.fill('How many coloured stripes can you see in the picture?');
  for (const [i, t] of ['None', 'Many'].entries()) await p.getByLabel(`Option ${i + 1}`, { exact: true }).fill(t);
  await p.getByRole('button', { name: 'Remove option 4' }).click();
  await p.getByRole('button', { name: 'Remove option 3' }).click();
  await p.getByLabel('Option 2 is correct').check();
  await p.getByLabel('Choose a PNG, JPEG or WebP picture').setInputFiles(await pngFile());
  await p.getByText(/1024 × 576 px/).waitFor();
  await p.locator('#q-level').selectOption('6');
  await p.getByRole('button', { name: 'Save question', exact: true }).click();
  await p.getByText('Describe the picture (alternative text) for pupils who cannot see it.').waitFor();
  await p.getByLabel('Describe the picture (alternative text)').fill('Coloured diagonal stripes');
  await p.getByRole('button', { name: 'Save question', exact: true }).click();
  await p.locator('main h1', { hasText: 'Question bank' }).waitFor();

  const qs = await myQuestions('demo-teacher-1');
  const by = (s) => qs.find((q) => q.stem.startsWith(s));
  assert.deepEqual([by('Which number').type, by('Which number').correct, by('Which number').topic, by('Which number').marks], ['mcq', 'o1', 'Multiples', 2]);
  assert.deepEqual([by('Which of these').correct, by('Which of these').partialCredit], [['o1', 'o3'], true]);
  assert.equal(by('A square').correct, 'true');
  assert.deepEqual(by('Ten tens').correct, [{ accepted: ['hundred', '100'] }, { accepted: ['thousand', '1000'] }]);
  assert.deepEqual(by('Match each').correct, { l1: 'r1', l2: 'r2', l3: 'r3' });
  assert.deepEqual(by('What do we call').acceptedAnswers, ['octagon', 'an octagon']);
  assert.match(by('Explain how').markingGuide, /repeated addition/);
  const img = by('How many coloured');
  assert.equal(img.options.length, 2);
  const media = await E.read(`media/${img.mediaId}`);
  assert.match(media.dataUrl, /^data:image\/(webp|jpeg);base64,/);
  assert.deepEqual([media.width, media.height, media.alt, media.ownerUid], [1024, 576, 'Coloured diagonal stripes', 'demo-teacher-1']);
  assert.ok(media.bytes <= 240 * 1024);
  assert.deepEqual(problems, []);
  await context.close();
});

test('question bank: shared by subject, copy, archive and delete; other subjects stay hidden', async () => {
  // Abena Owusu teaches English only: she does not see the Mathematics bank.
  const t2 = await E.teacherAt('/exams/questions', 'Question bank', { email: 'a.owusu@demo.bsems.test' });
  await t2.page.getByText('No questions yet').waitFor();
  const denied = await inPage(t2.page, `return attempt(f.getDoc(f.doc(db, 'questions', 'demo-q1')).then((s) => s.data()));`);
  assert.equal(denied.code, 'permission-denied');
  const wrongSubject = await inPage(t2.page, `return attempt(f.addDoc(f.collection(db, 'questions'), { ownerUid: auth.currentUser.uid, subjectId: 'math', level: 6, type: 'theory', stem: 'x', marks: 1, status: 'draft', createdAt: f.serverTimestamp(), updatedAt: f.serverTimestamp() }));`);
  assert.equal(wrongSubject.code, 'permission-denied');
  await t2.context.close();

  const { context, page } = await E.teacherAt('/exams/questions', 'Question bank');
  await page.getByLabel('Written by').selectOption('mine');
  await row(page, 'What is 12 × 3?').waitFor();
  await page.getByRole('button', { name: /^Archive What is 12/ }).click();
  await eventually(async () => (await E.read('questions/demo-q1')).status, 'archived');
  await page.getByRole('button', { name: /^Restore What is 12/ }).click();
  await eventually(async () => (await E.read('questions/demo-q1')).status, 'draft');
  await page.getByRole('button', { name: /^Delete Which number is a multiple/ }).click();
  await confirm(page, 'Delete question');
  await row(page, 'Which number is a multiple').waitFor({ state: 'detached' });
  // Put demo-q1 back to ready for the exam tests.
  await E.asOwner(async (db) => { const { doc, updateDoc } = await import('firebase/firestore'); await updateDoc(doc(db, 'questions', 'demo-q1'), { status: 'ready' }); });
  await context.close();
});

// ------------------------------------------------------------------ examinations

test('exam builder: save a draft, submit for approval; paper has no answers, key has them; locked afterwards', async () => {
  const { context, page, problems } = await E.teacherAt('/exams/new', 'Create examination');
  const p = page;
  // Only assigned class/subject pairs are offered.
  const pairsOffered = await p.locator('#x-cs option').allTextContents();
  assert.deepEqual(pairsOffered.sort(), ['Basic 6 A — Mathematics', 'Basic 6 A — Science', 'Basic 9 A — Mathematics']);
  await p.locator('#x-cs').selectOption('b6a|math');
  await p.getByLabel('Title').fill('Basic 6 Mathematics — Weekly Test');
  await p.getByLabel('Duration (minutes)').fill('20');
  for (const s of ['Which of these are even', 'Ten tens make', 'Match each shape', 'How many coloured', 'Explain how you would check']) {
    await p.getByRole('button', { name: new RegExp(`^Add: ${s}`) }).click();
  }
  await p.getByRole('button', { name: 'Move question 2 up' }).click();
  await p.getByText('5 questions').waitFor();
  // Submitting needs a proposed time.
  await p.getByRole('button', { name: 'Submit for approval' }).click();
  await p.getByText(/Propose when the examination should take place/).waitFor();
  const day = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
  await p.locator('#x-start').fill(`${day}T09:00`);
  await p.locator('#x-end').fill(`${day}T09:10`);
  await p.getByRole('button', { name: 'Save draft' }).click();
  await p.getByText('The proposed window must be at least 20 minutes long.').waitFor();
  await p.locator('#x-end').fill(`${day}T11:00`);
  await p.getByRole('button', { name: 'Save draft' }).click();
  await p.waitForURL(/#\/exams\/edit\//);
  const examId = decodeURIComponent(p.url().split('/edit/')[1]);
  let exam = await E.read(`exams/${examId}`);
  assert.deepEqual([exam.status, exam.questionCount, exam.ownerUid, exam.classId, exam.termId, exam.gradingSchemeId], ['draft', 5, 'demo-teacher-1', 'b6a', 't2026-1', 'primary-example']);
  assert.equal(exam.proposedStartsAt.toDate().toISOString(), `${day}T09:00:00.000Z`);

  await p.getByRole('button', { name: 'Submit for approval' }).click();
  await confirm(page, 'Submit');
  await p.waitForURL(/#\/exams\/requests/);
  exam = await E.read(`exams/${examId}`);
  const paper = await E.read(`examPapers/${examId}`);
  const key = (await E.read(`answerKeys/${examId}`)).keys;
  assert.equal(exam.status, 'submitted');
  assert.equal(paper.questions.length, 5);
  assert.equal(exam.totalMarks, paper.questions.reduce((n, q) => n + q.marks, 0));
  assert.deepEqual(paperLeaks(paper), [], 'no answers in the paper');
  assert.equal(paper.questions[0].type, 'fill_blank', 'order kept (moved up)');
  assert.equal(paper.questions[0].blanks, 2);
  const matching = paper.questions.find((q) => q.type === 'matching');
  assert.deepEqual(matching.left.map((l) => l.text), ['Triangle', 'Square', 'Pentagon']);
  assert.notDeepEqual(matching.right.map((r) => r.text), ['3', '4', '5'], 'right column mixed up');
  assert.equal(paper.mediaIds.length, 1);
  assert.deepEqual(key[matching.qid].correct, { l1: 'r1', l2: 'r2', l3: 'r3' });
  assert.ok(key[paper.questions[0].qid].correct[1].accepted.includes('thousand'));

  // After submission the teacher can no longer change the paper, key or exam content.
  const res = await inPage(p, `
    const r1 = await attempt(f.setDoc(f.doc(db, 'answerKeys', '${examId}'), { keys: {}, updatedAt: f.serverTimestamp() }));
    const r2 = await attempt(f.updateDoc(f.doc(db, 'exams', '${examId}'), { title: 'Changed', updatedAt: f.serverTimestamp() }));
    const r3 = await attempt(f.deleteDoc(f.doc(db, 'exams', '${examId}')));
    return [r1.code, r2.code, r3.code];`);
  assert.deepEqual(res, ['permission-denied', 'permission-denied', 'permission-denied']);

  await row(p, 'Weekly Test').waitFor();
  assert.match(await row(p, 'Weekly Test').textContent(), /Awaiting approval/);
  assert.deepEqual(problems, []);
  await context.close();

  // The administrator returns it; the teacher revises and resubmits.
  const admin = await E.adminAt(`/exams/view/${examId}`, 'Weekly Test');
  await admin.page.getByRole('button', { name: 'Return to teacher' }).click();
  await admin.page.getByRole('dialog').locator('textarea[name="note"]').fill('Please add one more question.');
  await confirm(admin.page, 'Return to teacher');
  await eventually(async () => (await E.read(`exams/${examId}`)).status, 'rejected');
  await admin.context.close();

  const t = await E.teacherAt('/exams/requests', 'Scheduling requests');
  await t.page.getByText('Note: Please add one more question.').waitFor();
  await t.page.getByRole('link', { name: 'Revise Basic 6 Mathematics — Weekly Test' }).click();
  await t.page.getByText('Returned by the administrator').waitFor();
  await t.page.getByRole('button', { name: /^Add: What is 12/ }).click();
  await t.page.getByRole('button', { name: 'Submit for approval' }).click();
  await confirm(t.page, 'Submit');
  await t.page.waitForURL(/#\/exams\/requests/);
  exam = await E.read(`exams/${examId}`);
  assert.deepEqual([exam.status, exam.questionCount], ['submitted', 6]);
  await t.context.close();
});

test('preview, copy and delete a draft; another teacher cannot read the exam', async () => {
  const { context, page, problems } = await E.teacherAt('/exams/manage', 'Manage examinations');
  await page.getByRole('link', { name: 'Preview Basic 6 Mathematics — Weekly Test' }).click();
  await page.locator('.qv').first().waitFor();
  assert.equal(await page.locator('.qv__key').count(), 0, 'answers hidden by default');
  await page.locator('.qv select').first().selectOption({ index: 1 });
  await page.getByLabel('Show the correct answers').check();
  await page.locator('.qv__key', { hasText: 'Correct: 3' }).waitFor();
  await page.locator('img.qv__img[alt="Coloured diagonal stripes"]').waitFor();

  await page.goto(`${E.base}/teacher/#/exams/manage`);
  await page.getByRole('button', { name: 'Copy Basic 6 Mathematics — Weekly Test' }).click();
  await page.waitForURL(/#\/exams\/edit\//);
  await page.locator('main h1', { hasText: '(copy)' }).waitFor();
  const copyId = decodeURIComponent(page.url().split('/edit/')[1]);
  const copy = await E.read(`exams/${copyId}`);
  assert.deepEqual([copy.status, copy.questionCount, copy.proposedStartsAt], ['draft', 6, null]);
  await page.goto(`${E.base}/teacher/#/exams/manage`);
  await page.getByRole('button', { name: 'Delete Basic 6 Mathematics — Weekly Test (copy)' }).click();
  await confirm(page, 'Delete draft');
  await row(page, '(copy)').waitFor({ state: 'detached' });
  assert.equal(await E.read(`exams/${copyId}`), undefined);
  assert.equal(await E.read(`answerKeys/${copyId}`), undefined);
  assert.deepEqual(problems, []);
  await context.close();

  const other = await E.teacherAt('/exams/manage', 'Manage examinations', { email: 'y.asare@demo.bsems.test' });
  await other.page.getByText('No examinations yet').waitFor();
  const res = await inPage(other.page, `return attempt(f.getDoc(f.doc(db, 'answerKeys', 'demo-live')).then((s) => s.data()));`);
  assert.equal(res.code, 'permission-denied');
  await other.context.close();
});

// ------------------------------------------------------------------ academics, dashboard, profile

test('academics: only assigned classes, subjects and pupils are visible', async () => {
  const { context, page, problems } = await E.teacherAt('/academics/classes', 'My classes');
  await row(page, 'Basic 6 A').waitFor();
  assert.deepEqual((await page.locator('tbody tr th').allTextContents()).sort(), ['Basic 6 A', 'Basic 9 A']);
  assert.match(await row(page, 'Basic 6 A').textContent(), /Mathematics, Science.*6/);
  await page.getByRole('link', { name: 'Pupils of Basic 9 A' }).click();
  await page.locator('main h1', { hasText: 'Students' }).waitFor();
  await row(page, 'BS-2026-0013').waitFor();
  assert.equal(await page.locator('tbody tr').count(), 6);
  await page.getByRole('combobox', { name: 'Class' }).selectOption('');
  await row(page, 'BS-2026-0007').waitFor();
  assert.equal(await page.locator('tbody tr').count(), 12);
  assert.equal(await row(page, 'BS-2026-0001').count(), 0, 'Basic 4 pupils are not listed');
  const res = await inPage(page, `return attempt(f.getDoc(f.doc(db, 'students', 'BS-2026-0001')).then((s) => s.data()));`);
  assert.equal(res.code, 'permission-denied');

  await page.goto(`${E.base}/teacher/#/academics/subjects`);
  await row(page, 'Mathematics').waitFor();
  assert.deepEqual((await page.locator('tbody tr th').allTextContents()).map((t) => t.replace(/[A-Z]+$/, '')).sort(), ['Mathematics', 'Science']);
  assert.deepEqual(problems, []);
  await context.close();
});

test('dashboard: counts, attention list, class announcement seen only by that class', async () => {
  const { context, page, problems } = await E.teacherAt('/dashboard', 'Dashboard');
  const stat = (label) => page.locator('.stat', { hasText: label }).locator('.stat__value');
  await stat('My classes').waitFor();
  assert.equal(await stat('My classes').textContent(), '2');
  assert.equal(await stat('Pupils').textContent(), '12');
  assert.equal(await stat('Awaiting approval').textContent(), '1');
  await page.getByText('Basic 6 Mathematics — Class Test 1 · Basic 6 A').waitFor();
  await page.getByRole('button', { name: 'Post to my class' }).click();
  const d = page.getByRole('dialog');
  await d.getByLabel('Class').selectOption('b9a');
  await d.getByLabel('Title').fill('Bring a ruler');
  await d.getByLabel('Message').fill('Bring a ruler and pencil to Thursday’s maths lesson.');
  await confirm(page, 'Post announcement');
  await page.locator('.feed li', { hasText: 'Bring a ruler' }).waitFor();

  // Forged post to a class the teacher does not teach is refused by the rules.
  const forged = await inPage(page, `return attempt(f.addDoc(f.collection(db, 'notifications'), { title: 'x', body: 'y', audienceType: 'class', audienceValue: 'b4a', kind: 'announcement', createdBy: auth.currentUser.uid, createdAt: f.serverTimestamp(), expiresAt: null }));`);
  assert.equal(forged.code, 'permission-denied');

  const pupil = await E.openContext();
  await E.login(pupil.page, 'BS-2026-0013');
  const seen = await inPage(pupil.page, `return attempt(f.getDocs(f.query(f.collection(db, 'notifications'), f.where('audienceType', '==', 'class'), f.where('audienceValue', '==', 'b9a'))).then((s) => s.docs.map((x) => x.data().title)));`);
  assert.ok(seen.ok && seen.value.includes('Bring a ruler'));
  await pupil.context.close();

  await page.getByRole('button', { name: 'Delete announcement Bring a ruler' }).click();
  await confirm(page, 'Delete announcement');
  await page.locator('.feed li', { hasText: 'Bring a ruler' }).waitFor({ state: 'detached' });
  assert.deepEqual(problems, []);
  await context.close();
});

test('profile: a teacher changes their own name; cannot change their role', async () => {
  const { context, page } = await E.teacherAt('/settings/profile', 'Profile');
  await page.getByText('Teacher', { exact: true }).first().waitFor();
  await page.getByLabel('Full name').fill('Kojo Mensah-Bonsu');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await page.getByText('Profile saved.').waitFor();
  assert.equal((await E.read('users/demo-teacher-1')).displayName, 'Kojo Mensah-Bonsu');
  const res = await inPage(page, `return attempt(f.updateDoc(f.doc(db, 'users', auth.currentUser.uid), { role: 'admin', updatedAt: f.serverTimestamp() }));`);
  assert.equal(res.code, 'permission-denied');
  await context.close();
});

test('accessibility: teacher pages have no serious axe violations (desktop and phone)', async () => {
  const { context, page } = await E.teacherAt('/dashboard', 'Dashboard', { bypassCSP: true });
  await page.locator('.stat').first().waitFor();
  assert.deepEqual(await axeViolations(page), [], '/dashboard');
  for (const [route, ready] of [['/exams/questions', 'tbody tr'], ['/exams/questions/new', '.qv, .editor-preview'], ['/exams/new', '.picked-list li'],
    ['/exams/manage', 'tbody tr'], ['/exams/requests', 'tbody tr'], ['/exams/preview/demo-live', '.qv'], ['/academics/classes', 'tbody tr'],
    ['/academics/students', 'tbody tr'], ['/settings/profile', 'form']]) {
    await page.goto(`${E.base}/teacher/#${route}`);
    await page.locator(ready).first().waitFor();
    assert.deepEqual(await axeViolations(page), [], route);
  }
  await context.close();
  const phone = await E.teacherAt('/exams/preview/demo-live', 'Class Test 1', { bypassCSP: true, viewport: { width: 375, height: 740 } });
  await phone.page.locator('.qv').first().waitFor();
  assert.deepEqual(await axeViolations(phone.page), [], 'phone preview');
  const overflow = await phone.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  assert.equal(overflow, false, 'no sideways scrolling on a phone');
  await phone.context.close();
});
