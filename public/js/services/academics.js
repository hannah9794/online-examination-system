// Academic structure: classes, subjects, years, terms, enrolments and teaching assignments.
// Field rules (types, lengths, ids) are enforced by the Security Rules; the UI validates first.
import { db } from '../core/firebase.js';
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp, setDoc, updateDoc, deleteDoc, limit,
} from '../core/sdk/firestore.js';
import { addAudit } from '../core/audit.js';
import { userError } from '../components/form-dialog.js';
import { invalidate, getSystem } from './reference.js';

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Short, readable ids for reference data ("b6a", "t2027-2"). */
export function validId(id) {
  return ID_RE.test(id) ? null : 'Use 1–40 lower-case letters, digits or dashes, starting with a letter or digit.';
}

/** Create a document with a chosen id; refuses to overwrite an existing one. */
export async function createWithId(name, id, data) {
  const ref = doc(db, name, id);
  if ((await getDoc(ref)).exists()) throw userError(`The ID "${id}" is already used. Choose another.`);
  await setDoc(ref, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  invalidate(name);
}

export async function updateFields(name, id, data) {
  await updateDoc(doc(db, name, id), { ...data, updatedAt: serverTimestamp() });
  invalidate(name);
}

export async function removeDoc(name, id) {
  await deleteDoc(doc(db, name, id));
  invalidate(name);
}

/** True when any document in `name` has field == value (used before deleting reference data). */
export async function isReferenced(name, field, value) {
  const snap = await getDocs(query(collection(db, name), where(field, '==', value), limit(1)));
  return !snap.empty;
}

// ------------------------------------------------------------------ system settings

/** Audited partial update of settings/system (current year/term, options). */
export async function updateSystem(actor, changes, summary) {
  const batch = writeBatch(db);
  const auditId = addAudit(batch, { actor, action: 'settings.update', targetType: 'settings', targetId: 'system', summary });
  batch.update(doc(db, 'settings', 'system'), { ...changes, lastAuditId: auditId, updatedAt: serverTimestamp() });
  await batch.commit();
  invalidate('settings/system');
}

/** Make a year current: its status becomes 'current' (others 'closed' if they were current). */
export async function setCurrentYear(actor, year, allYears) {
  await updateSystem(actor, { currentYearId: year.id, currentTermId: null }, `Current academic year set to ${year.label}`);
  for (const y of allYears) {
    if (y.id === year.id && y.status !== 'current') await updateFields('academicYears', y.id, { status: 'current' });
    else if (y.id !== year.id && y.status === 'current') await updateFields('academicYears', y.id, { status: 'closed' });
  }
}

export async function setCurrentTerm(actor, term, allTerms) {
  await updateSystem(actor, { currentTermId: term.id, currentYearId: term.yearId }, `Current term set to ${term.name} (${term.yearId})`);
  for (const t of allTerms) {
    if (t.id === term.id && t.status !== 'current') await updateFields('terms', t.id, { status: 'current' });
    else if (t.id !== term.id && t.status === 'current') await updateFields('terms', t.id, { status: 'closed' });
  }
}

// ------------------------------------------------------------------ teaching assignments

export const assignmentId = (a) => `${a.yearId}_${a.teacherUid}_${a.classId}_${a.subjectId}`;

export async function listAssignments(yearId) {
  const snap = await getDocs(query(collection(db, 'teachingAssignments'), where('yearId', '==', yearId)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Add, deactivate or remove an assignment and, in the same audited batch, refresh the teacher's
 * assignedClassIds / assignedSubjectIds (the Security Rules use them to scope teacher access).
 * @param {'add'|'remove'|'activate'|'deactivate'} op
 */
export async function changeAssignment(actor, teacher, a, op) {
  const system = await getSystem();
  const id = assignmentId(a);
  const ref = doc(db, 'teachingAssignments', id);
  const existing = await getDoc(ref);
  if (op === 'add' && existing.exists() && existing.data().active) throw userError('This teacher already has this class and subject.');

  // The teacher's current-year assignments after the change.
  const yearId = system?.currentYearId ?? a.yearId;
  const current = (await listAssignments(yearId)).filter((x) => x.teacherUid === teacher.id && x.id !== id && x.active);
  const willBeActive = op === 'add' || op === 'activate';
  if (a.yearId === yearId && willBeActive) current.push(a);
  const classIds = [...new Set(current.map((x) => x.classId))].sort();
  const subjectIds = [...new Set(current.map((x) => x.subjectId))].sort();

  const batch = writeBatch(db);
  if (op === 'remove') batch.delete(ref);
  else if (existing.exists()) batch.update(ref, { active: willBeActive, updatedAt: serverTimestamp() });
  else batch.set(ref, { yearId: a.yearId, teacherUid: teacher.id, classId: a.classId, subjectId: a.subjectId, active: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  const auditId = addAudit(batch, {
    actor, action: `assignment.${op}`, targetType: 'users', targetId: teacher.id,
    summary: `${teacher.displayName}: ${op} ${a.subjectId} in ${a.classId} (${a.yearId})`,
  });
  batch.update(doc(db, 'users', teacher.id), {
    assignedClassIds: classIds, assignedSubjectIds: subjectIds, lastAuditId: auditId, updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

// ------------------------------------------------------------------ enrolments

export const enrolmentId = (yearId, studentId) => `${yearId}_${studentId}`;

export async function listEnrolments(yearId, classId = null) {
  const filters = [where('yearId', '==', yearId)];
  if (classId) filters.push(where('classId', '==', classId));
  const snap = await getDocs(query(collection(db, 'enrolments'), ...filters));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

const CHUNK = 100; // students per batch (each may need up to 4 writes)

/**
 * Place students in a class for a year. Creates or updates each enrolment. When the year is the
 * current one, also moves the student record and (audited) the student's login to the class.
 * @param {{id: string, displayName?: string}} actor
 * @param {object[]} students  student records
 * @param {{ yearId: string, classId: string, previous?: 'completed'|null, fromYearId?: string }} target
 */
export async function enrolStudents(actor, students, { yearId, classId, completeFromYearId = null }) {
  const system = await getSystem({ fresh: true });
  const isCurrent = system?.currentYearId === yearId;
  for (let i = 0; i < students.length; i += CHUNK) {
    const part = students.slice(i, i + CHUNK);
    const existing = await Promise.all(part.map((s) => getDoc(doc(db, 'enrolments', enrolmentId(yearId, s.id)))));
    const batch = writeBatch(db);
    part.forEach((s, k) => {
      const ref = doc(db, 'enrolments', enrolmentId(yearId, s.id));
      if (existing[k].exists()) batch.update(ref, { classId, status: 'active', updatedAt: serverTimestamp() });
      else batch.set(ref, { yearId, studentId: s.id, classId, status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      if (completeFromYearId && completeFromYearId !== yearId) {
        batch.update(doc(db, 'enrolments', enrolmentId(completeFromYearId, s.id)), { status: 'completed', updatedAt: serverTimestamp() });
      }
      if (isCurrent) {
        batch.update(doc(db, 'students', s.id), { currentClassId: classId, currentYearId: yearId, updatedAt: serverTimestamp() });
        if (s.authUid) {
          const auditId = addAudit(batch, { actor, action: 'user.move_class', targetType: 'users', targetId: s.authUid, summary: `${s.id} moved to ${classId}` });
          batch.update(doc(db, 'users', s.authUid), { classId, lastAuditId: auditId, updatedAt: serverTimestamp() });
        }
      }
    });
    await batch.commit();
  }
}

export async function setEnrolmentStatus(enrolment, status) {
  await updateDoc(doc(db, 'enrolments', enrolment.id), { status, updatedAt: serverTimestamp() });
}
