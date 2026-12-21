// Exam lifecycle: create → submit → approve/schedule → close, and paper/key protection (S2, S7).
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { reset, cleanup, as, auditedBatch, EXAMS, fromNow, MIN } from './fixture.js';

beforeEach(reset);
after(cleanup);

const newExam = (over = {}) => {
  const { startsAt, endsAt, createdAt, updatedAt, ...base } = EXAMS.draft;
  return { ...base, startsAt: null, endsAt: null, status: 'draft', resultStatus: 'none', answersReleased: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over };
};

test('a teacher creates a draft exam for a class and subject they are assigned to', async () => {
  await assertSucceeds(setDoc(doc(await as('teacherA'), 'exams', 'e1'), newExam()));
});

test('exam creation outside assignments, pre-scheduled, or for someone else is refused', async () => {
  const t = await as('teacherA');
  await assertFails(setDoc(doc(t, 'exams', 'e1'), newExam({ classId: 'b7a' })));
  await assertFails(setDoc(doc(t, 'exams', 'e2'), newExam({ subjectId: 'eng' })));
  await assertFails(setDoc(doc(t, 'exams', 'e3'), newExam({ status: 'scheduled' })));
  await assertFails(setDoc(doc(t, 'exams', 'e4'), newExam({ startsAt: fromNow(MIN), endsAt: fromNow(60 * MIN) })));
  await assertFails(setDoc(doc(t, 'exams', 'e5'), newExam({ ownerUid: 'teacherB' })));
  await assertFails(setDoc(doc(t, 'exams', 'e6'), newExam({ durationMinutes: 500 })));
  await assertFails(setDoc(doc(await as('suspendedTeacher'), 'exams', 'e7'), newExam({ ownerUid: 'suspendedTeacher' })));
  await assertFails(setDoc(doc(await as('s1'), 'exams', 'e8'), newExam({ ownerUid: 's1' })));
});

test('the owner edits a draft and submits it together with the paper and key', async () => {
  const t = await as('teacherA');
  const b = writeBatch(t);
  b.update(doc(t, 'exams', 'draft'), { title: 'Revised test', status: 'submitted', updatedAt: serverTimestamp() });
  b.set(doc(t, 'examPapers', 'draft'), { questions: [{ qid: 'q1', stem: '1 + 1?' }], mediaIds: [], updatedAt: serverTimestamp() });
  b.set(doc(t, 'answerKeys', 'draft'), { keys: { q1: { correct: '2' } }, updatedAt: serverTimestamp() });
  await assertSucceeds(b.commit());
  // Once submitted the teacher can no longer edit, paper and key are locked too.
  await assertFails(updateDoc(doc(t, 'exams', 'draft'), { title: 'Sneaky edit', updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(t, 'answerKeys', 'draft'), { keys: {}, updatedAt: serverTimestamp() }));
});

test('teachers cannot schedule, approve or change the window of their own exam', async () => {
  const t = await as('teacherA');
  await assertFails(updateDoc(doc(t, 'exams', 'draft'), { status: 'scheduled', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(t, 'exams', 'draft'), { startsAt: fromNow(MIN), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(t, 'exams', 'live'), { durationMinutes: 240, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(await as('teacherB'), 'exams', 'draft'), { title: 'Not mine', updatedAt: serverTimestamp() }));
});

test('admin approves and schedules a submitted exam (audited, window ≥ duration)', async () => {
  const admin = await as('admin');
  await updateDoc(doc(await as('teacherA'), 'exams', 'draft'), { status: 'submitted', updatedAt: serverTimestamp() });
  let { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'draft', 'exam.schedule');
  batch.update(doc(admin, 'exams', 'draft'), { status: 'scheduled', startsAt: fromNow(60 * MIN), endsAt: fromNow(70 * MIN), lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit()); // 10-minute window < 30-minute duration
  ({ batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'draft', 'exam.schedule'));
  batch.update(doc(admin, 'exams', 'draft'), { status: 'scheduled', startsAt: fromNow(60 * MIN), endsAt: fromNow(120 * MIN), approvedBy: 'admin', approvedAt: serverTimestamp(), lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
});

test('admin exam decisions without an audit entry are refused', async () => {
  await updateDoc(doc(await as('teacherA'), 'exams', 'draft'), { status: 'submitted', updatedAt: serverTimestamp() });
  await assertFails(updateDoc(doc(await as('admin'), 'exams', 'draft'), { status: 'rejected', updatedAt: serverTimestamp() }));
});

test('illegal status jumps are refused even for admins', async () => {
  const admin = await as('admin');
  const { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'draft');
  batch.update(doc(admin, 'exams', 'draft'), { status: 'closed', lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
});

test('the window of an exam that has started cannot be moved', async () => {
  const admin = await as('admin');
  const { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'live');
  batch.update(doc(admin, 'exams', 'live'), { endsAt: fromNow(600 * MIN), lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
});

test('admin can close a live exam', async () => {
  const admin = await as('admin');
  const { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'live', 'exam.close');
  batch.update(doc(admin, 'exams', 'live'), { status: 'closed', lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
});

test('students see their class’s scheduled exams only (metadata)', async () => {
  const s1 = await as('s1');
  await assertSucceeds(getDoc(doc(s1, 'exams', 'live')));
  await assertSucceeds(getDoc(doc(s1, 'exams', 'future')));
  await assertFails(getDoc(doc(s1, 'exams', 'draft')));
  await assertFails(getDoc(doc(s1, 'exams', 'otherClass')));
  await assertSucceeds(getDocs(query(collection(s1, 'exams'), where('classId', '==', 'b6a'), where('status', '==', 'scheduled'), where('studentIds', '==', null))));
  await assertFails(getDocs(query(collection(s1, 'exams'), where('classId', '==', 'b6a'))));
});

test('students see a subset exam only when they are in it; lists must say so', async () => {
  const s1 = await as('s1');
  const s2 = await as('s2');
  await assertFails(getDoc(doc(s1, 'exams', 'subset')));
  await assertSucceeds(getDoc(doc(s2, 'exams', 'subset')));
  const base = (db) => [collection(db, 'exams'), where('classId', '==', 'b6a'), where('status', 'in', ['scheduled', 'closed', 'archived'])];
  await assertFails(getDocs(query(...base(s1))));
  const whole = await assertSucceeds(getDocs(query(...base(s1), where('studentIds', '==', null))));
  assert.ok(!whole.docs.some((d) => d.id === 'subset'));
  await assertSucceeds(getDocs(query(...base(s1), where('studentIds', 'array-contains', 'BS-0001'))));
  const mine = await assertSucceeds(getDocs(query(...base(s2), where('studentIds', 'array-contains', 'BS-0002'))));
  assert.deepEqual(mine.docs.map((d) => d.id), ['subset']);
  await assertFails(getDocs(query(...base(s1), where('studentIds', 'array-contains', 'BS-0002'))));
});

test('S2/S7: students cannot read papers or answer keys before starting an attempt', async () => {
  const s1 = await as('s1');
  await assertFails(getDoc(doc(s1, 'examPapers', 'live')));
  await assertFails(getDoc(doc(s1, 'answerKeys', 'live')));
  await assertFails(getDoc(doc(s1, 'answerKeys', 'publishedExam'))); // published but answers not released
});

test('teachers cannot read other teachers’ exams, papers or keys', async () => {
  const tB = await as('teacherB');
  await assertFails(getDoc(doc(tB, 'exams', 'live')));
  await assertFails(getDoc(doc(tB, 'examPapers', 'live')));
  await assertFails(getDoc(doc(tB, 'answerKeys', 'live')));
  await assertSucceeds(getDoc(doc(await as('teacherA'), 'answerKeys', 'live')));
});

test('drafts can be deleted by the owner; scheduled exams cannot', async () => {
  const t = await as('teacherA');
  await assertFails(deleteDoc(doc(t, 'exams', 'live')));
  await assertSucceeds(deleteDoc(doc(t, 'exams', 'draft')));
});
