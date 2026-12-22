// Students, classes, subjects, years, terms, enrolments, assignments (risks S3, S11).
import { test, beforeEach, after } from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { reset, cleanup, as } from './fixture.js';

beforeEach(reset);
after(cleanup);

const created = () => ({ createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

test('any active user can read reference data; visitors cannot', async () => {
  for (const uid of ['admin', 'teacherA', 's1']) {
    const db = await as(uid);
    await assertSucceeds(getDoc(doc(db, 'classes', 'b6a')));
    await assertSucceeds(getDoc(doc(db, 'subjects', 'math')));
    await assertSucceeds(getDoc(doc(db, 'academicYears', 'y2026')));
    await assertSucceeds(getDoc(doc(db, 'terms', 't1')));
    await assertSucceeds(getDoc(doc(db, 'gradingSchemes', 'jhs')));
  }
  await assertFails(getDoc(doc(await as(null), 'classes', 'b6a')));
});

test('only admins write reference data, and it is validated', async () => {
  const admin = await as('admin');
  await assertSucceeds(setDoc(doc(admin, 'classes', 'b1a'), { name: 'Basic 1 A', level: 1, stage: 'lower_primary', classTeacherUid: null, yearId: 'y2026', active: true, ...created() }));
  await assertFails(setDoc(doc(admin, 'classes', 'b10'), { name: 'Basic 10', level: 10, stage: 'jhs', classTeacherUid: null, yearId: 'y2026', active: true, ...created() }));
  await assertFails(setDoc(doc(admin, 'classes', 'bx'), { name: 'Basic X', level: 1, stage: 'lower_primary', classTeacherUid: null, yearId: 'y2026', active: true, extra: 'x', ...created() }));
  await assertFails(setDoc(doc(admin, 'academicYears', 'bad'), { label: '2026', startDate: '2026-09-01', endDate: '2027-07-31', status: 'current', ...created() }));
  await assertFails(setDoc(doc(admin, 'terms', 'bad'), { yearId: 'y2026', name: 'T', startDate: '2026-12-01', endDate: '2026-09-01', status: 'current', ...created() }));
  await assertFails(setDoc(doc(admin, 'subjects', 'sci'), { name: 'Science', code: 'SCI', levels: [1], active: true, createdAt: new Date(0), updatedAt: new Date(0) }));
  const teacher = await as('teacherA');
  await assertFails(setDoc(doc(teacher, 'subjects', 'sci'), { name: 'Science', code: 'SCI', levels: [1], active: true, ...created() }));
  await assertFails(updateDoc(doc(await as('s1'), 'classes', 'b6a'), { name: 'Mine', updatedAt: serverTimestamp() }));
});

test('S3: teachers read student records only for their assigned classes', async () => {
  const t = await as('teacherA');
  await assertSucceeds(getDoc(doc(t, 'students', 'BS-0001')));
  await assertFails(getDoc(doc(t, 'students', 'BS-0003')));
});

test('S11: teacher list queries must be limited to their own classes', async () => {
  const t = await as('teacherA');
  await assertSucceeds(getDocs(query(collection(t, 'students'), where('currentClassId', '==', 'b6a'))));
  await assertFails(getDocs(query(collection(t, 'students'), where('currentClassId', '==', 'b7a'))));
  await assertFails(getDocs(collection(t, 'students')));
});

test('S3: students read only their own student record', async () => {
  const s = await as('s1');
  await assertSucceeds(getDoc(doc(s, 'students', 'BS-0001')));
  await assertFails(getDoc(doc(s, 'students', 'BS-0002')));
  await assertFails(getDocs(collection(s, 'students')));
});

test('only admins create or edit student records, with the admission number as id', async () => {
  const rec = { firstName: 'Yaa', lastName: 'Fictional', searchName: 'fictional yaa', gender: 'F', admissionNo: 'BS-0050', currentClassId: 'b6a', currentYearId: 'y2026', authUid: null, status: 'active', ...created() };
  await assertSucceeds(setDoc(doc(await as('admin'), 'students', 'BS-0050'), rec));
  await assertFails(setDoc(doc(await as('admin'), 'students', 'BS-0051'), rec));
  await assertFails(setDoc(doc(await as('teacherA'), 'students', 'BS-0050'), rec));
  await assertFails(updateDoc(doc(await as('s1'), 'students', 'BS-0001'), { firstName: 'Changed', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(await as('admin'), 'students', 'BS-0001')));
});

test('enrolment and teaching-assignment ids must match their contents', async () => {
  const admin = await as('admin');
  await assertSucceeds(setDoc(doc(admin, 'enrolments', 'y2026_BS-0002'), { yearId: 'y2026', studentId: 'BS-0002', classId: 'b6a', status: 'active', ...created() }));
  await assertFails(setDoc(doc(admin, 'enrolments', 'wrong-id'), { yearId: 'y2026', studentId: 'BS-0002', classId: 'b6a', status: 'active', ...created() }));
  await assertSucceeds(setDoc(doc(admin, 'teachingAssignments', 'y2026_teacherB_b6a_eng'), { yearId: 'y2026', teacherUid: 'teacherB', classId: 'b6a', subjectId: 'eng', active: true, ...created() }));
  await assertFails(setDoc(doc(admin, 'teachingAssignments', 'dup'), { yearId: 'y2026', teacherUid: 'teacherB', classId: 'b6a', subjectId: 'eng', active: true, ...created() }));
});

test('enrolments and assignments are visible only to the people concerned', async () => {
  const s1 = await as('s1');
  await assertSucceeds(getDoc(doc(s1, 'enrolments', 'y2026_BS-0001')));
  await assertFails(getDoc(doc(s1, 'enrolments', 'y2026_BS-0003')));
  const tA = await as('teacherA');
  await assertSucceeds(getDoc(doc(tA, 'enrolments', 'y2026_BS-0001')));
  await assertFails(getDoc(doc(tA, 'enrolments', 'y2026_BS-0003')));
  await assertSucceeds(getDocs(query(collection(tA, 'teachingAssignments'), where('teacherUid', '==', 'teacherA'))));
  await assertFails(getDoc(doc(tA, 'teachingAssignments', 'y2026_teacherB_b7a_eng')));
  await assertFails(getDoc(doc(s1, 'teachingAssignments', 'y2026_teacherA_b6a_math')));
});
