// Taking an exam: start window, one attempt, trusted deadline, autosave, submission (S5, S6, S7).
import { test, beforeEach, after } from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { reset, cleanup, as, seed, attempt, ago, MIN } from './fixture.js';

beforeEach(reset);
after(cleanup);

const start = (examId, studentId, uid, over = {}) => ({
  examId, studentId, uid, classId: 'b6a', teacherUid: 'teacherA', status: 'in_progress',
  startedAt: serverTimestamp(), answers: {}, flagged: [], questionOrder: ['q1', 'q2'],
  lastSavedAt: serverTimestamp(), saveCount: 0, submittedAt: null, focusLossCount: 0,
  clientInfo: { tz: 'Africa/Accra' }, ...over,
});
const save = (n, over = {}) => ({ answers: { q1: 'a' }, flagged: ['q2'], lastSavedAt: serverTimestamp(), saveCount: n, ...over });

test('a student starts an open exam assigned to their class', async () => {
  await assertSucceeds(setDoc(doc(await as('s1'), 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1')));
});

test('S6: a second attempt (re-creating the same attempt) is refused', async () => {
  const s1 = await as('s1');
  await setDoc(doc(s1, 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1'));
  await assertFails(setDoc(doc(s1, 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1')));
});

test('S7: exams cannot be started before the window, in other classes, or when excluded', async () => {
  const s1 = await as('s1');
  await assertFails(setDoc(doc(s1, 'attempts', 'future_BS-0001'), start('future', 'BS-0001', 's1')));
  await assertFails(setDoc(doc(s1, 'attempts', 'draft_BS-0001'), start('draft', 'BS-0001', 's1')));
  await assertFails(setDoc(doc(s1, 'attempts', 'otherClass_BS-0001'), start('otherClass', 'BS-0001', 's1', { teacherUid: 'teacherB' })));
  await assertFails(setDoc(doc(s1, 'attempts', 'subset_BS-0001'), start('subset', 'BS-0001', 's1')));
  await assertSucceeds(setDoc(doc(await as('s2'), 'attempts', 'subset_BS-0002'), start('subset', 'BS-0002', 's2')));
});

test('attempts cannot be started for someone else or with forged values', async () => {
  const s1 = await as('s1');
  await assertFails(setDoc(doc(s1, 'attempts', 'live_BS-0002'), start('live', 'BS-0002', 's1')));
  await assertFails(setDoc(doc(s1, 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1', { startedAt: ago(-60 * MIN) })));
  await assertFails(setDoc(doc(s1, 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1', { answers: { q1: 'a' } })));
  await assertFails(setDoc(doc(s1, 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1', { status: 'submitted' })));
  await assertFails(setDoc(doc(s1, 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1', { teacherUid: 'teacherB' })));
  await assertFails(setDoc(doc(await as('suspendedStudent'), 'attempts', 'live_BS-0009'), start('live', 'BS-0009', 'suspendedStudent')));
  await assertFails(setDoc(doc(await as('teacherA'), 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1')));
});

test('S7: the paper becomes readable only with an open attempt; the key never', async () => {
  const s1 = await as('s1');
  await assertFails(getDoc(doc(s1, 'examPapers', 'live')));
  await setDoc(doc(s1, 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1'));
  await assertSucceeds(getDoc(doc(s1, 'examPapers', 'live')));
  await assertFails(getDoc(doc(s1, 'answerKeys', 'live')));
  // Another student in the same class without an attempt still cannot read it.
  await assertFails(getDoc(doc(await as('s2'), 'examPapers', 'live')));
});

test('autosave works while open and requires server time and an increasing counter', async () => {
  const s1 = await as('s1');
  const ref = doc(s1, 'attempts', 'live_BS-0001');
  await setDoc(ref, start('live', 'BS-0001', 's1'));
  await assertSucceeds(updateDoc(ref, save(1)));
  await assertSucceeds(updateDoc(ref, save(2, { answers: { q1: 'b', q2: 'Accra' } })));
  await assertFails(updateDoc(ref, save(2)));                                   // counter must increase
  await assertFails(updateDoc(ref, save(3, { lastSavedAt: ago(-30 * MIN) })));   // client clock rejected
  await assertFails(updateDoc(ref, save(3, { startedAt: ago(1) })));              // cannot reset the timer
  await assertFails(updateDoc(ref, save(3, { questionOrder: ['q2'] })));
});

test('S5: saves and submission after the trusted deadline (+60 s grace) are refused', async () => {
  // Started 40 minutes ago on a 30-minute exam: deadline passed 10 minutes ago.
  await seed('attempts/live_BS-0001', attempt('live', 'BS-0001', 's1', { startedAt: ago(40 * MIN), lastSavedAt: ago(35 * MIN), saveCount: 3 }));
  const ref = doc(await as('s1'), 'attempts', 'live_BS-0001');
  await assertFails(updateDoc(ref, save(4)));
  await assertFails(updateDoc(ref, save(4, { status: 'submitted', submittedAt: serverTimestamp() })));
  await assertFails(getDoc(doc(await as('s1'), 'examPapers', 'live')));
});

test('the grace period accepts a save that arrives just after time is up', async () => {
  // 30-minute exam started 30 min 20 s ago: 20 s late, within the 60 s grace.
  await seed('attempts/live_BS-0001', attempt('live', 'BS-0001', 's1', { startedAt: ago(30 * MIN + 20 * 1000), saveCount: 3 }));
  await assertSucceeds(updateDoc(doc(await as('s1'), 'attempts', 'live_BS-0001'), save(4, { status: 'submitted', submittedAt: serverTimestamp() })));
});

test('S6: after submission the attempt is frozen for the student', async () => {
  const s1 = await as('s1');
  const ref = doc(s1, 'attempts', 'live_BS-0001');
  await setDoc(ref, start('live', 'BS-0001', 's1'));
  await assertFails(updateDoc(ref, save(1, { status: 'submitted', submittedAt: ago(0) })));      // client time
  await assertSucceeds(updateDoc(ref, save(1, { status: 'submitted', submittedAt: serverTimestamp() })));
  await assertFails(updateDoc(ref, save(2)));
  await assertFails(updateDoc(ref, save(2, { status: 'in_progress', submittedAt: null })));
  await assertFails(getDoc(doc(s1, 'examPapers', 'live')));
});

test('students cannot change status to timed_out or alter focus-loss counts downwards', async () => {
  const s1 = await as('s1');
  const ref = doc(s1, 'attempts', 'live_BS-0001');
  await setDoc(ref, start('live', 'BS-0001', 's1'));
  await updateDoc(ref, save(1, { focusLossCount: 2 }));
  await assertFails(updateDoc(ref, save(2, { focusLossCount: 0 })));
  await assertFails(updateDoc(ref, save(2, { status: 'timed_out' })));
});

test('attempts are private to the student, the exam owner and admins', async () => {
  await setDoc(doc(await as('s1'), 'attempts', 'live_BS-0001'), start('live', 'BS-0001', 's1'));
  await assertSucceeds(getDoc(doc(await as('s1'), 'attempts', 'live_BS-0001')));
  await assertSucceeds(getDoc(doc(await as('s1'), 'attempts', 'future_BS-0001'))); // "have I started?" on a missing doc
  await assertFails(getDoc(doc(await as('s2'), 'attempts', 'live_BS-0001')));
  await assertFails(getDocs(query(collection(await as('s2'), 'attempts'), where('examId', '==', 'live'))));
  await assertSucceeds(getDocs(query(collection(await as('s1'), 'attempts'), where('studentId', '==', 'BS-0001'))));
  await assertSucceeds(getDocs(query(collection(await as('teacherA'), 'attempts'), where('teacherUid', '==', 'teacherA'), where('examId', '==', 'live'))));
  await assertFails(getDoc(doc(await as('teacherB'), 'attempts', 'live_BS-0001')));
  await assertSucceeds(getDoc(doc(await as('admin'), 'attempts', 'live_BS-0001')));
});

test('the exam owner closes an expired attempt as timed out, but not an open one', async () => {
  await setDoc(doc(await as('s2'), 'attempts', 'live_BS-0002'), start('live', 'BS-0002', 's2'));
  await seed('attempts/live_BS-0001', attempt('live', 'BS-0001', 's1', { startedAt: ago(40 * MIN) }));
  const t = await as('teacherA');
  const close = { status: 'timed_out', closedAt: serverTimestamp(), closedBy: 'teacherA' };
  await assertFails(updateDoc(doc(t, 'attempts', 'live_BS-0002'), close));
  await assertSucceeds(updateDoc(doc(t, 'attempts', 'live_BS-0001'), close));
  await assertFails(updateDoc(doc(await as('teacherB'), 'attempts', 'live_BS-0001'), { ...close, closedBy: 'teacherB' }));
});

test('teachers cannot edit students’ answers', async () => {
  await seed('attempts/live_BS-0001', attempt('live', 'BS-0001', 's1', { startedAt: ago(40 * MIN) }));
  await assertFails(updateDoc(doc(await as('teacherA'), 'attempts', 'live_BS-0001'), { answers: { q1: 'b' } }));
});
