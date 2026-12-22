// Accounts, roles, approval and suspension (plan §6; risks S1, S10).
import { test, beforeEach, after } from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { reset, cleanup, as, auditedBatch, seed } from './fixture.js';

beforeEach(reset);
after(cleanup);

const registration = (over = {}) => ({
  displayName: 'New Teacher', email: 'newbie@school.test', searchName: 'new teacher', requestedRole: 'teacher',
  role: null, status: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over,
});
const newbie = () => as('newbie', { email: 'newbie@school.test' });

test('a new user can register themselves as pending with no role', async () => {
  await assertSucceeds(setDoc(doc(await newbie(), 'users', 'newbie'), registration()));
});

test('S1: registering with a role is refused', async () => {
  for (const role of ['admin', 'teacher', 'student']) {
    await assertFails(setDoc(doc(await newbie(), 'users', 'newbie'), registration({ role })));
  }
});

test('S1: registering as active, as admin-requested, or with another email is refused', async () => {
  const db = await newbie();
  await assertFails(setDoc(doc(db, 'users', 'newbie'), registration({ status: 'active' })));
  await assertFails(setDoc(doc(db, 'users', 'newbie'), registration({ requestedRole: 'admin' })));
  await assertFails(setDoc(doc(db, 'users', 'newbie'), registration({ email: 'someone-else@school.test' })));
  await assertFails(setDoc(doc(db, 'users', 'newbie'), registration({ studentId: 'BS-0001' })));
});

test('nobody can create a profile for another uid by self-registration', async () => {
  await assertFails(setDoc(doc(await newbie(), 'users', 'someoneElse'), registration()));
});

test('registration is refused when the admin has disabled self-registration', async () => {
  await seed('settings/system', { currentYearId: 'y2026', currentTermId: 't1', allowSelfRegistration: false, autosaveSeconds: 15, maintenanceMode: false, bootstrapLocked: true, updatedAt: new Date(), lastAuditId: 'seed' });
  await assertFails(setDoc(doc(await newbie(), 'users', 'newbie'), registration()));
});

test('S1: users cannot change their own role, status or links', async () => {
  const db = await as('teacherA');
  for (const change of [{ role: 'admin' }, { status: 'disabled' }, { requestedRole: 'student' }, { assignedClassIds: ['b6a', 'b7a'] }]) {
    await assertFails(updateDoc(doc(db, 'users', 'teacherA'), { ...change, updatedAt: serverTimestamp() }));
  }
  const pending = await as('pending');
  await assertFails(updateDoc(doc(pending, 'users', 'pending'), { status: 'active', role: 'teacher', updatedAt: serverTimestamp() }));
  const stu = await as('s1');
  await assertFails(updateDoc(doc(stu, 'users', 's1'), { classId: 'b7a', updatedAt: serverTimestamp() }));
});

test('active users can edit their own display name and phone', async () => {
  await assertSucceeds(updateDoc(doc(await as('s1'), 'users', 's1'), {
    displayName: 'Akosua O.', searchName: 'akosua o.', phone: '0200000000', updatedAt: serverTimestamp(),
  }));
});

test('pending, suspended and rejected users can read their own profile only', async () => {
  const p = await as('pending');
  await assertSucceeds(getDoc(doc(p, 'users', 'pending')));
  await assertFails(getDoc(doc(p, 'users', 'admin')));
  await assertFails(getDoc(doc(p, 'classes', 'b6a')));
});

test('S10: suspended accounts cannot read or write school data', async () => {
  const t = await as('suspendedTeacher');
  await assertSucceeds(getDoc(doc(t, 'users', 'suspendedTeacher')));
  await assertFails(getDoc(doc(t, 'students', 'BS-0001')));
  await assertFails(getDoc(doc(t, 'exams', 'live')));
  await assertFails(updateDoc(doc(t, 'users', 'suspendedTeacher'), { displayName: 'Kwesi', searchName: 'kwesi', updatedAt: serverTimestamp() }));
  const s = await as('suspendedStudent');
  await assertFails(getDoc(doc(s, 'exams', 'live')));
  await assertFails(getDoc(doc(s, 'classes', 'b6a')));
});

test('admin approves a pending user when the change is audited in the same batch', async () => {
  const db = await as('admin');
  const { batch, auditId } = auditedBatch(db, 'admin', 'admin', 'users', 'pending', 'user.approve');
  batch.update(doc(db, 'users', 'pending'), { role: 'teacher', status: 'active', approvedBy: 'admin', approvedAt: serverTimestamp(), lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
});

test('admin role/status changes without an audit entry are refused', async () => {
  const db = await as('admin');
  await assertFails(updateDoc(doc(db, 'users', 'pending'), { role: 'teacher', status: 'active', updatedAt: serverTimestamp() }));
  // An audit entry about a different target does not count.
  const { batch, auditId } = auditedBatch(db, 'admin', 'admin', 'users', 'teacherB');
  batch.update(doc(db, 'users', 'pending'), { role: 'teacher', status: 'active', lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
});

test('admin can suspend another user but never change their own role or status', async () => {
  const db = await as('admin');
  let { batch, auditId } = auditedBatch(db, 'admin', 'admin', 'users', 'teacherB', 'user.suspend');
  batch.update(doc(db, 'users', 'teacherB'), { status: 'suspended', statusReason: 'Test', lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
  ({ batch, auditId } = auditedBatch(db, 'admin', 'admin', 'users', 'admin', 'user.suspend'));
  batch.update(doc(db, 'users', 'admin'), { status: 'suspended', lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
});

test('an active student account cannot be left without a student link', async () => {
  const db = await as('admin');
  const { batch, auditId } = auditedBatch(db, 'admin', 'admin', 'users', 's1');
  batch.update(doc(db, 'users', 's1'), { studentId: null, lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
});

test('admin can provision a student login for someone else (audited)', async () => {
  const db = await as('admin');
  const { batch, auditId } = auditedBatch(db, 'admin', 'admin', 'users', 'newStudentUid', 'user.provision');
  batch.set(doc(db, 'users', 'newStudentUid'), {
    displayName: 'Ama Fictional', email: 'bs-0010@students.bsems.invalid', searchName: 'ama fictional', requestedRole: 'student',
    role: 'student', status: 'active', studentId: 'BS-0010', classId: 'b6a', mustChangePassword: true,
    lastAuditId: auditId, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  await assertSucceeds(batch.commit());
});

test('admin cannot provision another admin directly', async () => {
  const db = await as('admin');
  const { batch, auditId } = auditedBatch(db, 'admin', 'admin', 'users', 'x');
  batch.set(doc(db, 'users', 'x'), {
    displayName: 'Shadow Admin', email: 'x@school.test', searchName: 'shadow admin', requestedRole: 'admin',
    role: 'admin', status: 'active', lastAuditId: auditId, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  await assertFails(batch.commit());
});

test('teachers and students cannot change other users', async () => {
  await assertFails(updateDoc(doc(await as('teacherA'), 'users', 's1'), { status: 'suspended', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(await as('s1'), 'users', 's2'), { displayName: 'Hacked', searchName: 'hacked', updatedAt: serverTimestamp() }));
});

test('profiles are private: students see only themselves, teachers see staff only', async () => {
  const s = await as('s1');
  await assertSucceeds(getDoc(doc(s, 'users', 's1')));
  await assertFails(getDoc(doc(s, 'users', 's2')));
  await assertFails(getDoc(doc(s, 'users', 'teacherA')));
  const t = await as('teacherA');
  await assertSucceeds(getDoc(doc(t, 'users', 'teacherB')));
  await assertFails(getDoc(doc(t, 'users', 's1')));
  await assertSucceeds(getDocs(query(collection(t, 'users'), where('role', '==', 'teacher'))));
  await assertFails(getDocs(collection(t, 'users')));
  await assertSucceeds(getDocs(collection(await as('admin'), 'users')));
});

test('user documents cannot be deleted from the app', async () => {
  await assertFails(deleteDoc(doc(await as('admin'), 'users', 'pending')));
  await assertFails(deleteDoc(doc(await as('s1'), 'users', 's1')));
});

test('unauthenticated visitors cannot read any profile', async () => {
  await assertFails(getDoc(doc(await as(null), 'users', 'admin')));
});
