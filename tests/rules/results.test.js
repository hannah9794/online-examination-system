// Marking, approval and publication of results (S4).
import { test, beforeEach, after } from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { reset, cleanup, as, auditedBatch, result, getEnv } from './fixture.js';

beforeEach(reset);
after(cleanup);

const marks = (examId, studentId, over = {}) => {
  const { createdAt, updatedAt, ...r } = result(examId, studentId, over);
  return { ...r, markedAt: serverTimestamp(), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
};

test('the exam owner records marks while marking is open', async () => {
  const t = await as('teacherA');
  await assertSucceeds(setDoc(doc(t, 'results', 'marking_BS-0002'), marks('marking', 'BS-0002')));
  await assertSucceeds(updateDoc(doc(t, 'results', 'marking_BS-0001'), { manualScore: 4, totalScore: 9, percentage: 90, markedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('S4: invalid or inconsistent marks are refused', async () => {
  const t = await as('teacherA');
  await assertFails(setDoc(doc(t, 'results', 'marking_BS-0002'), marks('marking', 'BS-0002', { totalScore: 11, manualScore: 6 }))); // > total marks
  await assertFails(setDoc(doc(t, 'results', 'marking_BS-0002'), marks('marking', 'BS-0002', { totalScore: 7 })));                  // ≠ auto + manual
  await assertFails(setDoc(doc(t, 'results', 'marking_BS-0002'), marks('marking', 'BS-0002', { published: true })));
  await assertFails(setDoc(doc(t, 'results', 'wrong-id'), marks('marking', 'BS-0002')));
  await assertFails(setDoc(doc(t, 'results', 'marking_BS-0003'), marks('marking', 'BS-0003')));                                   // not in this class
});

test('S4: a group examination takes results only for the pupils it was set for', async () => {
  // Turn the marking exam into a group exam for BS-0001 only.
  const e = await getEnv();
  await e.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), 'exams', 'marking'), { studentIds: ['BS-0001'] }));
  const t = await as('teacherA');
  await assertFails(setDoc(doc(t, 'results', 'marking_BS-0002'), marks('marking', 'BS-0002')));
  await assertSucceeds(updateDoc(doc(t, 'results', 'marking_BS-0001'), { manualScore: 4, totalScore: 9, percentage: 90, markedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('S4: marks cannot be written before marking opens or after submission for approval', async () => {
  const t = await as('teacherA');
  await assertFails(setDoc(doc(t, 'results', 'live_BS-0001'), marks('live', 'BS-0001')));            // resultStatus none
  await assertFails(updateDoc(doc(t, 'results', 'publishedExam_BS-0001'), { manualScore: 5, totalScore: 10, percentage: 100, markedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('S4: students and other teachers can never write results', async () => {
  await assertFails(setDoc(doc(await as('s2'), 'results', 'marking_BS-0002'), marks('marking', 'BS-0002', { teacherUid: 's2', markedBy: 's2' })));
  await assertFails(updateDoc(doc(await as('s1'), 'results', 'publishedExam_BS-0001'), { totalScore: 10 }));
  await assertFails(setDoc(doc(await as('teacherB'), 'results', 'marking_BS-0002'), marks('marking', 'BS-0002', { teacherUid: 'teacherB', markedBy: 'teacherB' })));
  await assertFails(deleteDoc(doc(await as('admin'), 'results', 'marking_BS-0001')));
});

test('teacher submits results for approval; admin approves and publishes with the result flags', async () => {
  const t = await as('teacherA');
  await assertSucceeds(updateDoc(doc(t, 'exams', 'marking'), { resultStatus: 'submitted', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(t, 'exams', 'marking'), { resultStatus: 'published', updatedAt: serverTimestamp() }));
  const admin = await as('admin');
  let { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'marking', 'result.approve');
  batch.update(doc(admin, 'exams', 'marking'), { resultStatus: 'approved', lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
  // Publishing a result flag is refused unless the exam is published in the same batch.
  await assertFails(updateDoc(doc(admin, 'results', 'marking_BS-0001'), { published: true, updatedAt: serverTimestamp() }));
  ({ batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'marking', 'result.publish'));
  batch.update(doc(admin, 'exams', 'marking'), { resultStatus: 'published', lastAuditId: auditId, updatedAt: serverTimestamp() });
  batch.update(doc(admin, 'results', 'marking_BS-0001'), { published: true, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(doc(await as('s1'), 'results', 'marking_BS-0001')));
});

test('admin can return results to the teacher, who can then correct them', async () => {
  await updateDoc(doc(await as('teacherA'), 'exams', 'marking'), { resultStatus: 'submitted', updatedAt: serverTimestamp() });
  const admin = await as('admin');
  const { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'marking', 'result.return');
  batch.update(doc(admin, 'exams', 'marking'), { resultStatus: 'returned', reviewNote: 'Check Q2', lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
  await assertSucceeds(updateDoc(doc(await as('teacherA'), 'results', 'marking_BS-0001'), { manualScore: 2, totalScore: 7, percentage: 70, markedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('admin mark corrections must be audited', async () => {
  const admin = await as('admin');
  const change = { manualScore: 5, totalScore: 10, percentage: 100, markedBy: 'admin', markedAt: serverTimestamp(), updatedAt: serverTimestamp() };
  await assertFails(updateDoc(doc(admin, 'results', 'publishedExam_BS-0001'), change));
  const { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'results', 'publishedExam_BS-0001', 'result.correct');
  batch.update(doc(admin, 'results', 'publishedExam_BS-0001'), { ...change, lastAuditId: auditId });
  await assertSucceeds(batch.commit());
});

test('students read only their own published results', async () => {
  const s1 = await as('s1');
  await assertSucceeds(getDoc(doc(s1, 'results', 'publishedExam_BS-0001')));
  await assertFails(getDoc(doc(s1, 'results', 'publishedExam_BS-0002')));
  await assertFails(getDoc(doc(s1, 'results', 'marking_BS-0001')));               // not published
  await assertSucceeds(getDocs(query(collection(s1, 'results'), where('studentId', '==', 'BS-0001'), where('published', '==', true))));
  await assertFails(getDocs(query(collection(s1, 'results'), where('studentId', '==', 'BS-0001'))));
});

test('answer keys reach students only after publication AND release, and only if they sat it', async () => {
  const admin = await as('admin');
  const { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'publishedExam', 'result.release_answers');
  batch.update(doc(admin, 'exams', 'publishedExam'), { answersReleased: true, lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDoc(doc(await as('s1'), 'answerKeys', 'publishedExam')));   // sat the exam
  await assertFails(getDoc(doc(await as('s2'), 'answerKeys', 'publishedExam')));       // no attempt
});

test('answers cannot be released before results are published', async () => {
  const admin = await as('admin');
  const { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'exams', 'marking');
  batch.update(doc(admin, 'exams', 'marking'), { answersReleased: true, lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
});
