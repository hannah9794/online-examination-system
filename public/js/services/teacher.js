// Teacher services: assignments, pupils of assigned classes, question bank, images and
// examination drafts. Every query is limited to what the Security Rules let a teacher read.
import { db } from '../core/firebase.js';
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp, addDoc, updateDoc, deleteDoc, Timestamp,
} from '../core/sdk/firestore.js';
import { compileExam, paperLeaks } from '../core/questions.js';
import { userError } from '../components/form-dialog.js';

const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const chunks = (xs, n) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

// ------------------------------------------------------------------ assignments and pupils

/** The teacher's teaching assignments (all years; filter by yearId / active as needed). */
export async function listMyAssignments(uid) {
  return rows(await getDocs(query(collection(db, 'teachingAssignments'), where('teacherUid', '==', uid))));
}

/** Pupils whose current class is one of classIds (rules allow only the teacher's own classes). */
export async function listPupils(classIds) {
  const out = [];
  for (const part of chunks([...new Set(classIds)], 30)) {
    out.push(...rows(await getDocs(query(collection(db, 'students'), where('currentClassId', 'in', part)))));
  }
  return out;
}

// ------------------------------------------------------------------ question bank

/** The teacher's own questions plus questions of the subjects they teach (shared bank). */
export async function listQuestions(profile) {
  const own = getDocs(query(collection(db, 'questions'), where('ownerUid', '==', profile.id)));
  const subjects = profile.assignedSubjectIds ?? [];
  const shared = chunks(subjects, 30).map((part) => getDocs(query(collection(db, 'questions'), where('subjectId', 'in', part))));
  const all = new Map();
  for (const snap of await Promise.all([own, ...shared])) for (const d of snap.docs) all.set(d.id, { id: d.id, ...d.data() });
  return [...all.values()];
}

export async function getQuestion(id) {
  const snap = await getDoc(doc(db, 'questions', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Create (id null) or update the teacher's own question. `data` comes from normaliseQuestion(). */
export async function saveQuestion(profile, id, data) {
  if (!(profile.assignedSubjectIds ?? []).includes(data.subjectId)) throw userError('You can only add questions for subjects you teach.');
  if (id) {
    await updateDoc(doc(db, 'questions', id), { ...data, updatedAt: serverTimestamp() });
    return id;
  }
  const ref = await addDoc(collection(db, 'questions'), { ...data, ownerUid: profile.id, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  return ref.id;
}

export function setQuestionStatus(id, status) {
  return updateDoc(doc(db, 'questions', id), { status, updatedAt: serverTimestamp() });
}

/** Examinations keep their own compiled copy, so deleting a bank question never changes an exam. */
export function deleteQuestion(id) {
  return deleteDoc(doc(db, 'questions', id));
}

// ------------------------------------------------------------------ images

/** Store a prepared image (see core/image.js). Returns the media id. */
export async function saveImage(profile, { dataUrl, width, height, bytes }, alt) {
  const text = String(alt ?? '').trim();
  if (!text) throw userError('Describe the picture for pupils who cannot see it (alternative text).');
  const ref = await addDoc(collection(db, 'media'), {
    ownerUid: profile.id, dataUrl, alt: text.slice(0, 250), width, height, bytes, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function getImage(id) {
  if (!id) return null;
  const snap = await getDoc(doc(db, 'media', id));
  return snap.exists() ? { id, ...snap.data() } : null;
}

// ------------------------------------------------------------------ examinations

export async function listMyExams(uid) {
  return rows(await getDocs(query(collection(db, 'exams'), where('ownerUid', '==', uid))));
}

export async function getMyExam(id) {
  const snap = await getDoc(doc(db, 'exams', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Paper and key of the teacher's own exam. */
export async function getPaperAndKey(id) {
  const [p, k] = await Promise.all([getDoc(doc(db, 'examPapers', id)), getDoc(doc(db, 'answerKeys', id))]);
  return { paper: p.exists() ? p.data() : { questions: [], mediaIds: [] }, key: k.exists() ? k.data().keys : {} };
}

const ts = (d) => (d ? Timestamp.fromDate(d) : null);

/** Exam content fields from the builder's values. */
function content(v, compiled) {
  return {
    title: v.title.trim(), instructions: v.instructions?.trim() || null, subjectId: v.subjectId, classId: v.classId,
    yearId: v.yearId, termId: v.termId, type: v.type, studentIds: v.studentIds?.length ? v.studentIds : null,
    durationMinutes: v.durationMinutes, proposedStartsAt: ts(v.proposedStartsAt), proposedEndsAt: ts(v.proposedEndsAt),
    totalMarks: compiled.totalMarks, questionCount: compiled.questionCount,
    shuffleQuestions: Boolean(v.shuffleQuestions), shuffleOptions: Boolean(v.shuffleOptions), gradingSchemeId: v.gradingSchemeId,
  };
}

function compile(questions) {
  const compiled = compileExam(questions);
  if (paperLeaks(compiled.paper).length) throw new Error('Paper would contain answers.'); // never expected
  if (compiled.totalMarks > 1000) throw userError('The examination is worth more than 1,000 marks. Remove some questions.');
  if (compiled.questionCount > 200) throw userError('Use at most 200 questions.');
  return compiled;
}

/**
 * Save the builder: creates the exam (first save) or updates a draft/returned exam, then writes
 * the compiled paper and answer key. With submit = true the exam goes for approval in the same batch.
 * Returns the exam id.
 */
export async function saveExam(profile, examId, values, questions, { submit = false } = {}) {
  const compiled = compile(questions);
  const data = content(values, compiled);
  if (submit) {
    if (!compiled.questionCount) throw userError('Add at least one question before submitting.');
    const notReady = questions.filter((q) => q.status !== 'ready');
    if (notReady.length) throw userError(`${notReady.length === 1 ? 'One question is' : `${notReady.length} questions are`} still a draft or archived. Mark them ready first.`);
  }
  let id = examId;
  if (!id) {
    const ref = await addDoc(collection(db, 'exams'), {
      ...data, ownerUid: profile.id, startsAt: null, endsAt: null, status: 'draft', resultStatus: 'none', answersReleased: false,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    id = ref.id;
  }
  const batch = writeBatch(db);
  // Paper and key first: the rules check the exam is still a draft before this batch.
  batch.set(doc(db, 'examPapers', id), { ...compiled.paper, updatedAt: serverTimestamp() });
  batch.set(doc(db, 'answerKeys', id), { keys: compiled.key, updatedAt: serverTimestamp() });
  batch.update(doc(db, 'exams', id), { ...data, status: submit ? 'submitted' : 'draft', updatedAt: serverTimestamp() });
  await batch.commit();
  return id;
}

/** Withdraw nothing, just move a returned exam back to draft for editing. */
export function reopenExam(examId) {
  return updateDoc(doc(db, 'exams', examId), { status: 'draft', updatedAt: serverTimestamp() });
}

/** Delete the teacher's own draft with its paper and key. */
export async function deleteDraft(exam) {
  if (exam.status !== 'draft') throw userError('Only drafts can be deleted.');
  const batch = writeBatch(db);
  batch.delete(doc(db, 'examPapers', exam.id));
  batch.delete(doc(db, 'answerKeys', exam.id));
  batch.delete(doc(db, 'exams', exam.id));
  await batch.commit();
}

/** Bank questions of a compiled exam, in paper order (missing ones reported). */
export async function questionsOf(paper) {
  const found = await Promise.all(paper.questions.map((q) => getQuestion(q.qid).catch(() => null)));
  return { questions: found.filter(Boolean), missing: paper.questions.filter((_, i) => !found[i]).map((q) => q.qid) };
}
