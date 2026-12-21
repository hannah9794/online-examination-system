// Marking data for the teacher who owns an examination (PROJECT_PLAN §7.3).
// Marks are computed by core/marking.js in this (teacher's) browser; the Security Rules accept a
// result only from the exam owner, while marking is open, with totals within the exam's marks.
import { db } from '../core/firebase.js';
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp, updateDoc,
} from '../core/sdk/firestore.js';
import { addAudit } from '../core/audit.js';
import { buildResult, applyMark } from '../core/marking.js';
import { userError } from '../components/form-dialog.js';
import { listPupils, getPaperAndKey } from './teacher.js';

const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
export const resultIdOf = (examId, studentId) => `${examId}_${studentId}`;

export async function listExamAttempts(uid, examId) {
  return rows(await getDocs(query(collection(db, 'attempts'), where('examId', '==', examId), where('teacherUid', '==', uid))));
}

export async function listExamResults(uid, examId) {
  return rows(await getDocs(query(collection(db, 'results'), where('examId', '==', examId), where('teacherUid', '==', uid))));
}

/** All results of the teacher's exams (for class results and analysis). */
export async function listMyResults(uid) {
  return rows(await getDocs(query(collection(db, 'results'), where('teacherUid', '==', uid))));
}

export async function getScheme(id) {
  if (!id) return null;
  const snap = await getDoc(doc(db, 'gradingSchemes', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** The pupils an exam was set for: its class, or the selected group. */
export function rollOf(exam, pupils) {
  return pupils
    .filter((s) => s.currentClassId === exam.classId && s.status === 'active' && (!exam.studentIds || exam.studentIds.includes(s.id)))
    .sort((a, b) => (a.searchName ?? a.id).localeCompare(b.searchName ?? b.id));
}

/** Everything the marking pages need for one exam. */
export async function loadMarking(uid, exam) {
  const [pk, pupils, attempts, results, scheme] = await Promise.all([
    getPaperAndKey(exam.id), listPupils([exam.classId]), listExamAttempts(uid, exam.id), listExamResults(uid, exam.id), getScheme(exam.gradingSchemeId),
  ]);
  return { paper: pk.paper, keys: pk.key, roll: rollOf(exam, pupils), attempts, results, scheme };
}

/** Owner step none → marking. */
export function startMarking(exam) {
  return updateDoc(doc(db, 'exams', exam.id), { resultStatus: 'marking', updatedAt: serverTimestamp() });
}

/** Owner step marking/returned → submitted (locks the teacher's marks until the admin returns them). */
export async function submitForApproval(profile, exam) {
  const batch = writeBatch(db);
  addAudit(batch, { actor: profile, action: 'result.submit', targetType: 'exams', targetId: exam.id, summary: `${exam.title}: results submitted for approval` });
  batch.update(doc(db, 'exams', exam.id), { resultStatus: 'submitted', updatedAt: serverTimestamp() });
  await batch.commit();
}

function resultDoc(profile, exam, studentId, fields, previous) {
  return {
    examId: exam.id, studentId, classId: exam.classId, subjectId: exam.subjectId, termId: exam.termId, teacherUid: profile.id,
    ...fields,
    maxScore: exam.totalMarks, published: false, markedBy: profile.id, markedAt: serverTimestamp(),
    createdAt: previous?.createdAt ?? serverTimestamp(), updatedAt: serverTimestamp(),
  };
}

/**
 * Automatic marking: (re)builds the result of every pupil who handed in (or ran out of time).
 * After the window has ended, pupils who never handed in are recorded as absent.
 * Teacher marks, overrides and comments already saved are kept.
 * @returns {{ marked: number, absent: number, waiting: number }}
 */
export async function autoMark(profile, exam, data, now = Date.now()) {
  if (!['marking', 'returned'].includes(exam.resultStatus)) throw userError('Start marking first.');
  const ended = exam.endsAt && now >= exam.endsAt.toMillis();
  const attempts = new Map(data.attempts.map((a) => [a.studentId, a]));
  const previous = new Map(data.results.map((r) => [r.studentId, r]));
  const batch = writeBatch(db);
  let marked = 0; let absent = 0; let waiting = 0;
  for (const s of data.roll) {
    const a = attempts.get(s.id);
    const done = a && ['submitted', 'timed_out'].includes(a.status);
    if (!done && !ended) continue;          // may still be writing or may still start
    if (a?.status === 'in_progress') continue; // close it in live monitoring first
    const fields = buildResult({ paper: data.paper, keys: data.keys, attempt: a, previous: previous.get(s.id), maxScore: exam.totalMarks, scheme: data.scheme });
    if (fields.absent) absent++; else marked++;
    if (fields.status !== 'final') waiting++;
    batch.set(doc(db, 'results', resultIdOf(exam.id, s.id)), resultDoc(profile, exam, s.id, fields, previous.get(s.id)));
  }
  if (!marked && !absent) throw userError(ended ? 'There is nothing to mark yet.' : 'No pupil has handed in yet.');
  addAudit(batch, { actor: profile, action: 'result.auto_mark', targetType: 'exams', targetId: exam.id,
    summary: `${exam.title}: ${marked} marked automatically, ${absent} absent` });
  await batch.commit();
  return { marked, absent, waiting };
}

/**
 * Save the teacher's marks for one pupil: { qid: { awarded, comment } }.
 * @returns {object} the saved mark fields
 */
export async function saveMarks(profile, exam, result, marks, scheme) {
  if (!['marking', 'returned'].includes(exam.resultStatus)) throw userError('These results are locked: they have been submitted for approval.');
  let fields = { perQuestion: result.perQuestion };
  const changed = [];
  for (const [qid, m] of Object.entries(marks)) {
    const before = fields.perQuestion[qid];
    try {
      fields = { ...fields, ...applyMark({ ...result, ...fields }, qid, m, exam.totalMarks, scheme) };
    } catch (err) {
      throw userError(`Question ${Object.keys(result.perQuestion).indexOf(qid) + 1}: ${err.message}`);
    }
    const after = fields.perQuestion[qid];
    if (!before.marked || before.awarded !== after.awarded) changed.push(`${qid} ${before.awarded}→${after.awarded}`);
  }
  const { pending, ...rest } = fields;
  const batch = writeBatch(db);
  const auditId = addAudit(batch, { actor: profile, action: 'result.mark', targetType: 'results', targetId: result.id,
    summary: `${result.studentId}: ${changed.join(', ') || 'comments'}` });
  batch.set(doc(db, 'results', result.id), {
    ...resultDoc(profile, exam, result.studentId, {
      perQuestion: rest.perQuestion, autoScore: rest.autoScore, manualScore: rest.manualScore, totalScore: rest.totalScore,
      percentage: rest.percentage, grade: rest.grade, remark: rest.remark, absent: false, status: rest.status,
    }, result),
    lastAuditId: auditId,
  });
  await batch.commit();
  return rest;
}
