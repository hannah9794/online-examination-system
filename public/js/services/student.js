// Data a signed-in pupil may read. Every query mirrors the Security Rules, which check
// the pupil's own class and student ID; nothing here can widen what a pupil sees.
import { db } from '../core/firebase.js';
import { collection, doc, getDoc, getDocs, query, where } from '../core/sdk/firestore.js';
import { getAll, getSystem } from './reference.js';

const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const PUPIL_EXAM_STATUSES = ['scheduled', 'closed', 'archived'];

/** Reference data and the pupil's own record, loaded once per view. */
export async function studentScope(ctx) {
  const p = ctx.profile;
  const [system, classes, subjects, terms, years, record] = await Promise.all([
    getSystem(), getAll('classes'), getAll('subjects'), getAll('terms'), getAll('academicYears'),
    p.studentId ? getDoc(doc(db, 'students', p.studentId)).then((s) => (s.exists() ? { id: s.id, ...s.data() } : null)) : null,
  ]);
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const subjectMap = new Map(subjects.map((s) => [s.id, s]));
  const termMap = new Map(terms.map((t) => [t.id, t]));
  const yearLabel = (id) => years.find((y) => y.id === id)?.label ?? id;
  return {
    system, record, myClass: classMap.get(p.classId) ?? null,
    term: termMap.get(system?.currentTermId) ?? null,
    terms: [...termMap.values()].sort((a, b) => String(b.startDate ?? '').localeCompare(String(a.startDate ?? ''))),
    className: (id) => classMap.get(id)?.name ?? id,
    subjectName: (id) => subjectMap.get(id)?.name ?? id,
    termLabel: (id) => { const t = termMap.get(id); return t ? `${t.name}, ${yearLabel(t.yearId)}` : id; },
  };
}

/** Examinations for the pupil's class that are for them (whole class, or a group including them). */
export async function listMyExams(profile) {
  if (!profile.classId || !profile.studentId) return [];
  const col = collection(db, 'exams');
  const base = [where('classId', '==', profile.classId), where('status', 'in', PUPIL_EXAM_STATUSES)];
  const [whole, chosen] = await Promise.all([
    getDocs(query(col, ...base, where('studentIds', '==', null))),
    getDocs(query(col, ...base, where('studentIds', 'array-contains', profile.studentId))),
  ]);
  return [...rows(whole), ...rows(chosen)];
}

export async function getMyExam(id) {
  const snap = await getDoc(doc(db, 'exams', id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function listMyAttempts(profile) {
  if (!profile.studentId) return [];
  return rows(await getDocs(query(collection(db, 'attempts'), where('studentId', '==', profile.studentId))));
}

export async function getMyAttempt(profile, examId) {
  const snap = await getDoc(doc(db, 'attempts', `${examId}_${profile.studentId}`));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Only published results; the rules refuse anything else. */
export async function listMyResults(profile) {
  if (!profile.studentId) return [];
  return rows(await getDocs(query(collection(db, 'results'), where('studentId', '==', profile.studentId), where('published', '==', true))));
}

export async function getMyResult(profile, examId) {
  const snap = await getDoc(doc(db, 'results', `${examId}_${profile.studentId}`));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

/** Question paper and correct answers, readable only once the school has released them. */
export async function getReleasedReview(examId) {
  const [paper, key] = await Promise.all([getDoc(doc(db, 'examPapers', examId)), getDoc(doc(db, 'answerKeys', examId))]);
  return { paper: paper.exists() ? paper.data() : null, key: key.exists() ? key.data().keys : {} };
}

export async function getMedia(id) {
  const snap = await getDoc(doc(db, 'media', id));
  return snap.exists() ? snap.data() : null;
}
