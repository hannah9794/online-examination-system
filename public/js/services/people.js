// Student records, staff profiles and school-created logins.
import { db } from '../core/firebase.js';
import {
  collection, doc, getDoc, getDocs, query, where, writeBatch, serverTimestamp,
} from '../core/sdk/firestore.js';
import { addAudit } from '../core/audit.js';
import { STUDENT_EMAIL_DOMAIN } from '../core/auth-routing.js';
import { temporaryPassword } from '../core/temp-password.js';
import { userError } from '../components/form-dialog.js';
import { createLogin } from './provision.js';
import { getSystem } from './reference.js';
import { enrolmentId } from './academics.js';

const clean = (v) => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  return s === '' ? null : s;
};

export const ADMISSION_RE = /^[A-Z0-9][A-Z0-9/-]{1,39}$/;

export const fullName = (s) => [s.firstName, s.otherNames, s.lastName].filter(Boolean).join(' ');
export const sortName = (s) => `${s.lastName} ${s.firstName} ${s.otherNames ?? ''}`.toLowerCase().replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ students

export async function listStudents() {
  const snap = await getDocs(collection(db, 'students'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

function studentFields(v) {
  return {
    firstName: clean(v.firstName),
    lastName: clean(v.lastName),
    otherNames: clean(v.otherNames),
    gender: v.gender,
    dateOfBirth: v.dateOfBirth || null,
    guardianName: clean(v.guardianName),
    guardianPhone: clean(v.guardianPhone),
  };
}

/** New student record and its enrolment for the current year (one batch). */
export async function createStudent(values) {
  const system = await getSystem({ fresh: true });
  if (!system?.currentYearId) throw userError('Set the current academic year first (Academics › Academic years).');
  const id = String(values.admissionNo).trim().toUpperCase();
  if (!ADMISSION_RE.test(id)) throw userError('Admission numbers use capital letters, digits, "/" or "-" (2–40 characters).');
  if ((await getDoc(doc(db, 'students', id))).exists()) throw userError(`Admission number ${id} already exists.`);
  const fields = studentFields(values);
  const batch = writeBatch(db);
  batch.set(doc(db, 'students', id), {
    ...fields, searchName: sortName(fields), admissionNo: id, currentClassId: values.classId,
    currentYearId: system.currentYearId, authUid: null, status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'enrolments', enrolmentId(system.currentYearId, id)), {
    yearId: system.currentYearId, studentId: id, classId: values.classId, status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  await batch.commit();
  return id;
}

/** Edit personal details. If the student has a login, its display name is kept in step (audited). */
export async function updateStudent(actor, student, values) {
  const fields = studentFields(values);
  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), { ...fields, searchName: sortName(fields), updatedAt: serverTimestamp() });
  const name = fullName(fields);
  if (student.authUid && name !== fullName(student)) {
    const auditId = addAudit(batch, { actor, action: 'user.update', targetType: 'users', targetId: student.authUid, summary: `Name updated from student record ${student.id}` });
    batch.update(doc(db, 'users', student.authUid), { displayName: name, searchName: name.toLowerCase(), lastAuditId: auditId, updatedAt: serverTimestamp() });
  }
  await batch.commit();
}

/**
 * Record status (active / inactive / graduated / transferred). Leaving the school also suspends
 * the login; returning to active reactivates it. Both audited.
 */
export async function setStudentStatus(actor, student, status) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), { status, updatedAt: serverTimestamp() });
  if (student.authUid) {
    const user = (await getDoc(doc(db, 'users', student.authUid))).data();
    const loginStatus = status === 'active' ? 'active' : 'suspended';
    if (user && user.status !== loginStatus && ['active', 'suspended'].includes(user.status)) {
      const auditId = addAudit(batch, { actor, action: loginStatus === 'active' ? 'user.reactivate' : 'user.suspend', targetType: 'users', targetId: student.authUid, summary: `Student ${student.id} is now ${status}` });
      batch.update(doc(db, 'users', student.authUid), {
        status: loginStatus, statusReason: loginStatus === 'active' ? null : `Student record marked ${status}.`, lastAuditId: auditId, updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();
}

/**
 * Create a username login for a pupil: username = admission number. A temporary password is
 * returned to show once; the pupil must change it at first sign-in.
 * @returns {{ username: string, password: string }}
 */
export async function provisionStudentLogin(actor, student) {
  if (student.authUid) throw userError('This student already has a login. Use "Replace login" instead.');
  return issueStudentLogin(actor, student, null);
}

/**
 * Replace a pupil's login (forgotten password, compromised account): a new account is created
 * and linked; the old one is disabled. Results are keyed by admission number, so nothing is lost.
 */
export async function reprovisionStudentLogin(actor, student) {
  if (!student.authUid) throw userError('This student has no login yet.');
  return issueStudentLogin(actor, student, student.authUid);
}

async function issueStudentLogin(actor, student, oldUid) {
  const password = temporaryPassword();
  const name = fullName(student);
  // Firebase keeps the old account, so a replacement login needs a new username:
  // BS-2026-0001 → BS-2026-0001-R2 → BS-2026-0001-R3 … (the first that is free).
  for (let n = oldUid ? 2 : 1; n < 30; n++) {
    const username = n === 1 ? student.id.toLowerCase() : `${student.id.toLowerCase()}-r${n}`;
    const email = `${username}@${STUDENT_EMAIL_DOMAIN}`;
    try {
      await createLogin(email, password, (uid) => commitStudentLogin(actor, student, uid, email, name, oldUid));
      return { username: username.toUpperCase(), password };
    } catch (err) {
      if (err?.code !== 'auth/email-already-in-use') throw err;
      if (n === 1) throw userError('A login with this username already exists. Use "Replace login" instead.');
    }
  }
  throw userError('Too many replacement logins for this pupil. Contact the system administrator.');
}

async function commitStudentLogin(actor, student, uid, email, name, oldUid) {
  const batch = writeBatch(db);
  const auditId = addAudit(batch, { actor, action: oldUid ? 'user.reprovision' : 'user.provision', targetType: 'users', targetId: uid, summary: `Login for student ${student.id}` });
  batch.set(doc(db, 'users', uid), {
    displayName: name, searchName: name.toLowerCase(), email, requestedRole: 'student', role: 'student', status: 'active',
    studentId: student.id, classId: student.currentClassId, mustChangePassword: true,
    approvedBy: actor.id, approvedAt: serverTimestamp(), lastAuditId: auditId, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'students', student.id), { authUid: uid, updatedAt: serverTimestamp() });
  if (oldUid) {
    const oldAudit = addAudit(batch, { actor, action: 'user.disable', targetType: 'users', targetId: oldUid, summary: `Login replaced for student ${student.id}` });
    batch.update(doc(db, 'users', oldUid), { status: 'disabled', statusReason: 'This login was replaced by the school.', lastAuditId: oldAudit, updatedAt: serverTimestamp() });
  }
  await batch.commit();
}

// ------------------------------------------------------------------ staff

/** Teachers and administrators. */
export async function listStaff() {
  const snap = await getDocs(query(collection(db, 'users'), where('role', 'in', ['teacher', 'admin'])));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** Create a staff login with a temporary password (must be changed at first sign-in). */
export async function provisionStaffLogin(actor, values) {
  const password = temporaryPassword();
  const email = String(values.email).trim().toLowerCase();
  const name = clean(values.displayName);
  await createLogin(email, password, async (uid) => {
    const batch = writeBatch(db);
    const auditId = addAudit(batch, { actor, action: 'user.provision', targetType: 'users', targetId: uid, summary: `Teacher login for ${name}` });
    batch.set(doc(db, 'users', uid), {
      displayName: name, searchName: name.toLowerCase(), email, requestedRole: 'teacher', role: 'teacher', status: 'active',
      phone: clean(values.phone), staffNo: clean(values.staffNo), assignedClassIds: [], assignedSubjectIds: [],
      mustChangePassword: true, approvedBy: actor.id, approvedAt: serverTimestamp(), lastAuditId: auditId,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    await batch.commit();
  });
  return { username: email, password };
}

/** Edit another user's name, phone or staff number (audited). */
export async function updateStaff(actor, user, values) {
  const name = clean(values.displayName);
  const batch = writeBatch(db);
  const auditId = addAudit(batch, { actor, action: 'user.update', targetType: 'users', targetId: user.id, summary: `Profile of ${name} updated` });
  batch.update(doc(db, 'users', user.id), {
    displayName: name, searchName: name.toLowerCase(), phone: clean(values.phone), staffNo: clean(values.staffNo),
    lastAuditId: auditId, updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

/** Own profile (name, phone): allowed by the self-update rule, no audit needed. */
export async function updateOwnProfile(user, values) {
  const name = clean(values.displayName);
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', user.id), { displayName: name, searchName: name.toLowerCase(), phone: clean(values.phone), updatedAt: serverTimestamp() });
  await batch.commit();
}
