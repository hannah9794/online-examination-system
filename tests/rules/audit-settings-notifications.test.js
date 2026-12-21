// Audit logs (S12), settings and the initial bootstrap, notifications.
import { test, beforeEach, after } from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { reset, cleanup, as, auditedBatch, getEnv } from './fixture.js';

beforeEach(reset);
after(cleanup);

const log = (actorUid, actorRole, over = {}) => ({ actorUid, actorRole, action: 'exam.create', targetType: 'exams', targetId: 'e1', summary: 'Created', at: serverTimestamp(), ...over });

test('active users append audit entries about themselves', async () => {
  await assertSucceeds(addDoc(collection(await as('teacherA'), 'auditLogs'), log('teacherA', 'teacher')));
  await assertSucceeds(addDoc(collection(await as('s1'), 'auditLogs'), log('s1', 'student', { action: 'attempt.submit', targetType: 'attempts', targetId: 'live_BS-0001' })));
});

test('S12: audit entries cannot be forged, back-dated, edited or deleted', async () => {
  const t = await as('teacherA');
  await assertFails(addDoc(collection(t, 'auditLogs'), log('admin', 'admin')));
  await assertFails(addDoc(collection(t, 'auditLogs'), log('teacherA', 'admin')));
  await assertFails(addDoc(collection(t, 'auditLogs'), log('teacherA', 'teacher', { at: new Date(0) })));
  await assertFails(addDoc(collection(t, 'auditLogs'), log('teacherA', 'teacher', { action: 'Bad Action!' })));
  await assertFails(addDoc(collection(await as('s1'), 'auditLogs'), log('s1', 'student', { action: 'user.approve' })));
  await assertFails(addDoc(collection(await as('pending'), 'auditLogs'), log('pending', null)));
  const ref = await addDoc(collection(await as('admin'), 'auditLogs'), log('admin', 'admin'));
  const admin = await as('admin');
  await assertFails(updateDoc(doc(admin, 'auditLogs', ref.id), { summary: 'rewritten' }));
  await assertFails(deleteDoc(doc(admin, 'auditLogs', ref.id)));
});

test('only admins read the audit log', async () => {
  await assertSucceeds(getDocs(collection(await as('admin'), 'auditLogs')));
  await assertFails(getDocs(collection(await as('teacherA'), 'auditLogs')));
  await assertFails(getDocs(collection(await as('s1'), 'auditLogs')));
});

test('school details are public; system settings need an active account', async () => {
  await assertSucceeds(getDoc(doc(await as(null), 'settings', 'school')));
  await assertFails(getDoc(doc(await as(null), 'settings', 'system')));
  await assertFails(getDoc(doc(await as('pending'), 'settings', 'system')));
  await assertSucceeds(getDoc(doc(await as('s1'), 'settings', 'system')));
  await assertFails(getDocs(collection(await as('teacherA'), 'settings')));
});

test('only admins change settings, always audited, with validated values', async () => {
  const admin = await as('admin');
  await assertFails(updateDoc(doc(admin, 'settings', 'school'), { name: 'New Name', updatedAt: serverTimestamp() }));
  let { batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'settings', 'school', 'settings.update');
  batch.update(doc(admin, 'settings', 'school'), { name: 'Fictional Basic School (Renamed)', lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
  ({ batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'settings', 'system', 'settings.update'));
  batch.update(doc(admin, 'settings', 'system'), { autosaveSeconds: 1, lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
  ({ batch, auditId } = auditedBatch(admin, 'admin', 'admin', 'settings', 'other', 'settings.update'));
  batch.set(doc(admin, 'settings', 'other'), { anything: true, lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertFails(batch.commit());
  const t = await as('teacherA');
  const tb = auditedBatch(t, 'teacherA', 'teacher', 'settings', 'school');
  tb.batch.update(doc(t, 'settings', 'school'), { name: 'Teacher School', lastAuditId: tb.auditId, updatedAt: serverTimestamp() });
  await assertFails(tb.batch.commit());
});

test('bootstrap: a console-promoted admin can create the initial settings on an empty database', async () => {
  const env = await getEnv();
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    // What the project owner does by hand in the Firebase console.
    await setDoc(doc(ctx.firestore(), 'users', 'owner'), { displayName: 'Owner', email: 'owner@school.test', searchName: 'owner', requestedRole: 'teacher', role: 'admin', status: 'active', createdAt: new Date(), updatedAt: new Date() });
  });
  const db = env.authenticatedContext('owner', { email: 'owner@school.test' }).firestore();
  const { batch, auditId } = auditedBatch(db, 'owner', 'admin', 'settings', 'system', 'settings.bootstrap');
  batch.set(doc(db, 'settings', 'system'), { currentYearId: null, currentTermId: null, allowSelfRegistration: true, autosaveSeconds: 15, maintenanceMode: false, bootstrapLocked: true, lastAuditId: auditId, updatedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());
  // A self-registered user can never take this path: their role is null.
  const reg = env.authenticatedContext('intruder', { email: 'intruder@school.test' }).firestore();
  await assertFails(setDoc(doc(reg, 'users', 'intruder'), { displayName: 'Intruder', email: 'intruder@school.test', searchName: 'intruder', requestedRole: 'teacher', role: 'admin', status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('notifications reach their audience only', async () => {
  const s1 = await as('s1');
  await assertSucceeds(getDoc(doc(s1, 'notifications', 'nAll')));
  await assertSucceeds(getDoc(doc(s1, 'notifications', 'nB6')));
  await assertFails(getDoc(doc(s1, 'notifications', 'nB7')));
  await assertSucceeds(getDocs(query(collection(s1, 'notifications'), where('audienceType', '==', 'class'), where('audienceValue', '==', 'b6a'))));
  await assertFails(getDocs(query(collection(s1, 'notifications'), where('audienceType', '==', 'class'))));
  await assertSucceeds(getDoc(doc(await as('teacherA'), 'notifications', 'nB6')));
  await assertFails(getDoc(doc(await as('teacherA'), 'notifications', 'nB7')));
  await assertFails(getDoc(doc(await as('suspendedStudent'), 'notifications', 'nAll')));
});

test('teachers post announcements to their own classes only; admins anywhere', async () => {
  const note = (over) => ({ title: 'Reminder', body: 'Test tomorrow.', audienceType: 'class', audienceValue: 'b6a', kind: 'announcement', createdAt: serverTimestamp(), expiresAt: null, ...over });
  const t = await as('teacherA');
  await assertSucceeds(addDoc(collection(t, 'notifications'), note({ createdBy: 'teacherA' })));
  await assertFails(addDoc(collection(t, 'notifications'), note({ createdBy: 'teacherA', audienceValue: 'b7a' })));
  await assertFails(addDoc(collection(t, 'notifications'), note({ createdBy: 'teacherA', audienceType: 'all', audienceValue: null })));
  await assertFails(addDoc(collection(t, 'notifications'), note({ createdBy: 'admin' })));
  await assertFails(addDoc(collection(await as('s1'), 'notifications'), note({ createdBy: 's1' })));
  await assertSucceeds(addDoc(collection(await as('admin'), 'notifications'), note({ createdBy: 'admin', audienceType: 'all', audienceValue: null })));
  await assertFails(updateDoc(doc(await as('admin'), 'notifications', 'nAll'), { title: 'Edited' }));
  await assertFails(deleteDoc(doc(t, 'notifications', 'nB7')));
  await assertSucceeds(deleteDoc(doc(t, 'notifications', 'nB6')));
});
