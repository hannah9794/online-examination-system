// A pupil's attempt at one examination (Phase 9). One document per pupil per exam
// (attempts/{examId}_{studentId}); the Security Rules check the window, the deadline,
// that the attempt is new, and that a handed-in attempt can no longer change.
import { db } from '../core/firebase.js';
import {
  doc, getDoc, getDocFromServer, setDoc, updateDoc, serverTimestamp,
} from '../core/sdk/firestore.js';
import { clockOffset } from '../core/exam-session.js';

export const attemptIdOf = (examId, studentId) => `${examId}_${studentId}`;
const ref = (id) => doc(db, 'attempts', id);
const row = (snap) => (snap.exists() ? { id: snap.id, ...snap.data() } : null);

/** Latest copy from the server, or this device's cached copy when offline. */
export async function readAttempt(id) {
  try { return { attempt: row(await getDocFromServer(ref(id))), fromServer: true }; } catch (err) {
    if (err?.code === 'permission-denied') throw err;
    return { attempt: row(await getDoc(ref(id))), fromServer: false };
  }
}

/** The question paper (readable only while the pupil's attempt is open). */
export async function readPaper(examId) {
  let snap;
  try { snap = await getDocFromServer(doc(db, 'examPapers', examId)); } catch (err) {
    if (err?.code === 'permission-denied') throw err;
    snap = await getDoc(doc(db, 'examPapers', examId));
  }
  return snap.exists() ? snap.data() : null;
}

/**
 * Starts the attempt. The rules refuse it outside the window, for another class or pupil,
 * or when an attempt already exists (no second attempts).
 * Returns { attempt, offset } where offset corrects this device's clock to server time.
 */
export async function startAttempt(profile, exam) {
  const id = attemptIdOf(exam.id, profile.studentId);
  const sentAt = Date.now();
  await setDoc(ref(id), {
    examId: exam.id, studentId: profile.studentId, uid: profile.id, classId: profile.classId, teacherUid: exam.ownerUid,
    status: 'in_progress', startedAt: serverTimestamp(), lastSavedAt: serverTimestamp(),
    answers: {}, flagged: [], questionOrder: [], saveCount: 0, submittedAt: null, focusLossCount: 0,
    clientInfo: { tz: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'unknown' },
  });
  const attempt = row(await getDocFromServer(ref(id)));
  return { attempt, offset: clockOffset(attempt.startedAt.toMillis(), sentAt, Date.now()) };
}

/**
 * Saves answers (and hands in when submit is true). Resolves when the server accepts it;
 * while offline the write waits in this device's queue and is sent on reconnection.
 * Rejects with permission-denied if it reaches the server after the deadline (+ grace)
 * or after the attempt was handed in or closed.
 */
export function saveAttempt(id, { answers, flagged, saveCount, focusLossCount, submit = false }) {
  return updateDoc(ref(id), {
    answers, flagged, saveCount, focusLossCount, lastSavedAt: serverTimestamp(),
    status: submit ? 'submitted' : 'in_progress', submittedAt: submit ? serverTimestamp() : null,
  });
}

/**
 * Measures the server clock with one save + one read (used when resuming an attempt).
 * Returns { attempt, offset }.
 */
export async function syncClock(id, state) {
  const sentAt = Date.now();
  await saveAttempt(id, state);
  const attempt = row(await getDocFromServer(ref(id)));
  return { attempt, offset: clockOffset(attempt.lastSavedAt.toMillis(), sentAt, Date.now()) };
}

export async function getExamForPupil(id) {
  const snap = await getDoc(doc(db, 'exams', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}
