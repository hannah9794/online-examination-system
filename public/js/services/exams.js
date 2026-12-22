// Examination review, scheduling, monitoring and result approval/publication (administrator).
// Every decision is one audited batch; the Security Rules enforce the allowed status steps.
import { db } from '../core/firebase.js';
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp, Timestamp, onSnapshot, updateDoc,
} from '../core/sdk/firestore.js';
import { addAudit } from '../core/audit.js';
import { rescore } from '../core/grading.js';
import { userError } from '../components/form-dialog.js';

export const EXAM_STATUS = {
  draft: 'Draft', submitted: 'Awaiting approval', approved: 'Approved', scheduled: 'Scheduled',
  rejected: 'Returned to teacher', closed: 'Closed', archived: 'Archived',
};
export const RESULT_STATUS = {
  none: 'Not started', marking: 'Being marked', submitted: 'Awaiting approval', returned: 'Returned to teacher',
  approved: 'Approved', published: 'Published',
};
export const EXAM_TYPES = { class_test: 'Class test', mid_term: 'Mid-term', end_of_term: 'End of term', practice: 'Practice' };

const ms = (t) => (t?.toMillis ? t.toMillis() : t instanceof Date ? t.getTime() : null);

/** 'upcoming' | 'open' | 'ended' for a scheduled exam (by this device's clock; display only). */
export function windowState(exam, now = Date.now()) {
  if (exam.status !== 'scheduled' || !exam.startsAt) return null;
  if (now < ms(exam.startsAt)) return 'upcoming';
  if (now < ms(exam.endsAt)) return 'open';
  return 'ended';
}

export async function listExams() {
  const snap = await getDocs(collection(db, 'exams'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getExam(id) {
  const snap = await getDoc(doc(db, 'exams', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Paper (no answers) and answer key; administrators may read both. */
export async function getPaperAndKey(id) {
  const [paper, key] = await Promise.all([getDoc(doc(db, 'examPapers', id)), getDoc(doc(db, 'answerKeys', id))]);
  return { paper: paper.exists() ? paper.data() : { questions: [], mediaIds: [] }, key: key.exists() ? key.data().keys : {} };
}

export async function getMedia(id) {
  const snap = await getDoc(doc(db, 'media', id));
  return snap.exists() ? snap.data() : null;
}

/** One audited update of the exam document. */
async function review(actor, exam, changes, action, summary, extra = null) {
  const batch = writeBatch(db);
  const auditId = addAudit(batch, { actor, action, targetType: 'exams', targetId: exam.id, summary: `${exam.title}: ${summary}` });
  batch.update(doc(db, 'exams', exam.id), { ...changes, lastAuditId: auditId, updatedAt: serverTimestamp() });
  extra?.(batch);
  await batch.commit();
}

function checkWindow(exam, startsAt, endsAt) {
  if (!(startsAt instanceof Date) || !(endsAt instanceof Date)) throw userError('Enter both the opening and closing time.');
  if (startsAt.getTime() < Date.now() - 60_000) throw userError('The opening time is in the past.');
  if (endsAt.getTime() < startsAt.getTime() + exam.durationMinutes * 60_000) {
    throw userError(`The window must be at least as long as the exam (${exam.durationMinutes} minutes).`);
  }
}

export function approveExam(actor, exam) {
  return review(actor, exam, { status: 'approved', reviewNote: null, approvedBy: actor.id, approvedAt: serverTimestamp() }, 'exam.approve', 'approved');
}

/** Schedule (from submitted or approved) or move the window of a scheduled exam that has not started. */
export function scheduleExam(actor, exam, startsAt, endsAt) {
  checkWindow(exam, startsAt, endsAt);
  const changes = { status: 'scheduled', startsAt: Timestamp.fromDate(startsAt), endsAt: Timestamp.fromDate(endsAt) };
  if (exam.status === 'submitted') Object.assign(changes, { reviewNote: null, approvedBy: actor.id, approvedAt: serverTimestamp() });
  const verb = exam.status === 'scheduled' ? 'exam.reschedule' : 'exam.schedule';
  return review(actor, exam, changes, verb, `window ${startsAt.toISOString()} – ${endsAt.toISOString()}`);
}

export function unscheduleExam(actor, exam) {
  return review(actor, exam, { status: 'approved', startsAt: null, endsAt: null }, 'exam.unschedule', 'unscheduled');
}

export function rejectExam(actor, exam, note) {
  if (!String(note ?? '').trim()) throw userError('Explain what the teacher should change.');
  return review(actor, exam, { status: 'rejected', reviewNote: String(note).trim() }, 'exam.reject', 'returned to teacher');
}

export function closeExam(actor, exam) {
  return review(actor, exam, { status: 'closed' }, 'exam.close', 'closed');
}

export function archiveExam(actor, exam) {
  return review(actor, exam, { status: 'archived' }, 'exam.archive', 'archived');
}

/** Delete a draft or returned exam with its paper and key. */
export async function deleteExam(actor, exam) {
  if (!['draft', 'rejected'].includes(exam.status)) throw userError('Only draft or returned examinations can be deleted.');
  const batch = writeBatch(db);
  addAudit(batch, { actor, action: 'exam.delete', targetType: 'exams', targetId: exam.id, summary: `${exam.title}: deleted` });
  batch.delete(doc(db, 'examPapers', exam.id));
  batch.delete(doc(db, 'answerKeys', exam.id));
  batch.delete(doc(db, 'exams', exam.id));
  await batch.commit();
}

// ------------------------------------------------------------------ attempts (live monitoring)

/**
 * Live attempts for one exam. Returns the unsubscribe function.
 * Teachers must pass their uid: the rules only let them list attempts where teacherUid is theirs.
 */
export function watchAttempts(examId, onRows, onError, { teacherUid = null } = {}) {
  const filters = [where('examId', '==', examId), ...(teacherUid ? [where('teacherUid', '==', teacherUid)] : [])];
  return onSnapshot(query(collection(db, 'attempts'), ...filters),
    (snap) => onRows(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError);
}

/** Close an in-progress attempt whose deadline has passed (answers are kept as they were). */
export async function timeOutAttempt(actor, attempt) {
  await updateDoc(doc(db, 'attempts', attempt.id), { status: 'timed_out', closedAt: serverTimestamp(), closedBy: actor.id });
}

/** Device-clock estimate of an attempt's deadline (the rules use server time). */
export function attemptDeadline(attempt, exam) {
  const started = ms(attempt.startedAt);
  if (!started) return null;
  return Math.min(started + exam.durationMinutes * 60_000, ms(exam.endsAt));
}

// ------------------------------------------------------------------ results

export async function listResults(examId) {
  const snap = await getDocs(query(collection(db, 'results'), where('examId', '==', examId)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export function approveResults(actor, exam) {
  return review(actor, exam, { resultStatus: 'approved', reviewNote: null }, 'result.approve', 'results approved');
}

export function returnResults(actor, exam, note) {
  if (!String(note ?? '').trim()) throw userError('Explain what the teacher should check.');
  return review(actor, exam, { resultStatus: 'returned', reviewNote: String(note).trim() }, 'result.return', 'results returned to teacher');
}

/** Publish (or unpublish) in one batch with every result's `published` flag. */
export async function publishResults(actor, exam, { releaseAnswers = false } = {}) {
  const results = await listResults(exam.id);
  if (!results.length) throw userError('There are no results to publish.');
  if (results.length > 450) throw userError('Too many results to publish at once.');
  await review(actor, exam, { resultStatus: 'published', answersReleased: Boolean(releaseAnswers) }, 'result.publish',
    `results published${releaseAnswers ? ' with answers released' : ''}`, (batch) => {
      for (const r of results) batch.update(doc(db, 'results', r.id), { published: true, updatedAt: serverTimestamp() });
    });
}

export async function unpublishResults(actor, exam) {
  const results = await listResults(exam.id);
  await review(actor, exam, { resultStatus: 'approved', answersReleased: false }, 'result.unpublish', 'results withdrawn', (batch) => {
    for (const r of results) batch.update(doc(db, 'results', r.id), { published: false, updatedAt: serverTimestamp() });
  });
}

export function setAnswersReleased(actor, exam, released) {
  return review(actor, exam, { answersReleased: Boolean(released) }, released ? 'result.release_answers' : 'result.hide_answers',
    released ? 'answers released to pupils' : 'answers hidden from pupils');
}

/** Administrator correction of one result's manual mark (audited); total and grade recomputed. */
export async function correctResult(actor, result, { manualScore, absent, remarkNote }, scheme) {
  const manual = Number(manualScore);
  if (!Number.isFinite(manual) || manual < 0) throw userError('Enter a mark of 0 or more.');
  const auto = absent ? 0 : result.autoScore;
  const m = absent ? 0 : manual;
  if (auto + m > result.maxScore) throw userError(`The total cannot be more than ${result.maxScore}.`);
  const derived = rescore({ autoScore: auto, manualScore: m, maxScore: result.maxScore }, scheme);
  const batch = writeBatch(db);
  const auditId = addAudit(batch, { actor, action: 'result.correct', targetType: 'results', targetId: result.id,
    summary: `${result.studentId}: ${result.totalScore} → ${derived.totalScore}${remarkNote ? ` (${remarkNote})` : ''}` });
  batch.update(doc(db, 'results', result.id), {
    autoScore: auto, manualScore: m, absent: Boolean(absent), ...derived,
    markedBy: actor.id, markedAt: serverTimestamp(), lastAuditId: auditId, updatedAt: serverTimestamp(),
  });
  await batch.commit();
}
