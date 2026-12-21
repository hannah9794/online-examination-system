// Phase 3 acceptance: the fictional seed data works end-to-end with the real Security Rules,
// using real (emulated) sign-ins from the browser app configuration.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { startServer } from '../../scripts/dev-server.mjs';
import { loadPlaywright, routeFirebaseSdk } from '../helpers/browser.js';

const PASSWORD = 'Demo-pass-2026';
let server, browser, baseUrl;

before(async () => {
  execFileSync(process.execPath, ['scripts/seed-emulator.mjs'], { stdio: 'pipe' });
  server = await startServer(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await loadPlaywright().chromium.launch();
});

after(async () => {
  await browser?.close();
  await new Promise((r) => server?.close(r));
});

/** Run `fn` in the browser, signed in as `email`. fn receives { auth, db, f, attempt }. */
async function asUser(email, fn) {
  const context = await browser.newContext();
  await routeFirebaseSdk(context);
  const page = await context.newPage();
  await page.goto(baseUrl + '/');
  await page.evaluate(async ({ email, password }) => {
    const { auth, db } = await import('/js/core/firebase.js');
    const a = await import('/js/core/sdk/auth.js');
    const f = await import('/js/core/sdk/firestore.js');
    await a.signInWithEmailAndPassword(auth, email, password);
    const attempt = async (p) => { try { return { ok: true, value: await p }; } catch (e) { return { ok: false, code: e.code }; } };
    window.__test = { auth, db, f, attempt };
  }, { email, password: PASSWORD });
  // Playwright passes the function source over the DevTools protocol (not affected by the page CSP).
  const out = await page.evaluate(`(${fn.toString()})(window.__test)`);
  await context.close();
  return out;
}

test('a seeded student signs in, starts the open test, reads the paper but not the key', async () => {
  const r = await asUser('bs-2026-0007@students.bsems.invalid', async ({ auth, db, f, attempt }) => {
    const me = (await f.getDoc(f.doc(db, 'users', auth.currentUser.uid))).data();
    const exams = await f.getDocs(f.query(f.collection(db, 'exams'), f.where('classId', '==', me.classId), f.where('status', '==', 'scheduled'), f.where('studentIds', '==', null)));
    const ref = f.doc(db, 'attempts', `demo-live_${me.studentId}`);
    const start = await attempt(f.setDoc(ref, {
      examId: 'demo-live', studentId: me.studentId, uid: auth.currentUser.uid, classId: me.classId, teacherUid: 'demo-teacher-1',
      status: 'in_progress', startedAt: f.serverTimestamp(), answers: {}, flagged: [], questionOrder: ['q1', 'q2', 'q3', 'q4', 'q5'],
      lastSavedAt: f.serverTimestamp(), saveCount: 0, submittedAt: null, focusLossCount: 0, clientInfo: {},
    }));
    const paper = await attempt(f.getDocFromServer(f.doc(db, 'examPapers', 'demo-live')));
    const key = await attempt(f.getDocFromServer(f.doc(db, 'answerKeys', 'demo-live')));
    const submit = await attempt(f.updateDoc(ref, { answers: { q1: 'a', q2: 'false' }, lastSavedAt: f.serverTimestamp(), saveCount: 1, status: 'submitted', submittedAt: f.serverTimestamp() }));
    const again = await attempt(f.updateDoc(ref, { answers: { q1: 'b' }, lastSavedAt: f.serverTimestamp(), saveCount: 2 }));
    return {
      role: me.role, examTitles: exams.docs.map((d) => d.data().title).sort(), start: start.ok,
      paperHasNoAnswers: paper.ok && paper.value.data().questions.every((q) => !('correct' in q) && !('acceptedAnswers' in q)),
      keyCode: key.code, submit: submit.ok, resubmitCode: again.code,
    };
  });
  assert.equal(r.role, 'student');
  assert.deepEqual(r.examTitles, ['Basic 6 Mathematics — Class Test 1', 'Basic 6 Mathematics — Class Test 2']);
  assert.equal(r.start, true);
  assert.equal(r.paperHasNoAnswers, true);
  assert.equal(r.keyCode, 'permission-denied');
  assert.equal(r.submit, true);
  assert.equal(r.resubmitCode, 'permission-denied');
});

test('a seeded teacher sees only their own classes’ students', async () => {
  const r = await asUser('k.mensah@demo.bsems.test', async ({ db, f, attempt }) => {
    const b6 = await attempt(f.getDocs(f.query(f.collection(db, 'students'), f.where('currentClassId', '==', 'b6a'))));
    const b4 = await attempt(f.getDocs(f.query(f.collection(db, 'students'), f.where('currentClassId', '==', 'b4a'))));
    return { b6Count: b6.ok ? b6.value.size : -1, b4Code: b4.code };
  });
  assert.equal(r.b6Count, 6);
  assert.equal(r.b4Code, 'permission-denied');
});

test('the seeded pending account can read only its own profile', async () => {
  const r = await asUser('pending@demo.bsems.test', async ({ auth, db, f, attempt }) => {
    const own = await attempt(f.getDocFromServer(f.doc(db, 'users', auth.currentUser.uid)));
    const cls = await attempt(f.getDocFromServer(f.doc(db, 'classes', 'b6a')));
    return { status: own.ok ? own.value.data().status : null, classCode: cls.code };
  });
  assert.equal(r.status, 'pending');
  assert.equal(r.classCode, 'permission-denied');
});

test('the seeded admin can read the whole user list and pending approvals', async () => {
  const r = await asUser('admin@demo.bsems.test', async ({ db, f }) => {
    const pending = await f.getDocs(f.query(f.collection(db, 'users'), f.where('status', '==', 'pending')));
    const count = await f.getCountFromServer(f.collection(db, 'students'));
    return { pending: pending.size, students: count.data().count };
  });
  assert.equal(r.pending, 1);
  assert.equal(r.students, 18);
});
