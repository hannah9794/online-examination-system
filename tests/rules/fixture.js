// Shared fixture for Security Rules tests. All data is fictional.
// Every test starts from a freshly seeded emulator database (see reset()).
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  Timestamp, doc, collection, setDoc, writeBatch, serverTimestamp, setLogLevel,
} from 'firebase/firestore';

// Denied requests are expected in these tests; keep the SDK from logging each one.
setLogLevel('silent');

export const PROJECT_ID = 'demo-bsems';
const MIN = 60 * 1000;
export const ago = (ms) => Timestamp.fromMillis(Date.now() - ms);
export const fromNow = (ms) => Timestamp.fromMillis(Date.now() + ms);
export { MIN };

let env;

export async function getEnv() {
  if (!env) {
    env = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'),
        host: '127.0.0.1',
        port: 8080,
      },
    });
  }
  return env;
}

export async function cleanup() {
  if (env) await env.cleanup();
  env = undefined;
}

// --------------------------------------------------------------- users (uid → profile)
const stamp = () => ({ createdAt: ago(60 * MIN), updatedAt: ago(60 * MIN) });
const user = (displayName, email, extra) => ({
  displayName, email, searchName: displayName.toLowerCase(), requestedRole: extra.role ?? 'teacher',
  role: null, status: 'active', ...stamp(), ...extra,
});

export const USERS = {
  admin: user('Ama Admin', 'admin@school.test', { role: 'admin', requestedRole: 'teacher' }),
  admin2: user('Kofi Second Admin', 'admin2@school.test', { role: 'admin', requestedRole: 'teacher' }),
  teacherA: user('Efua Mensah', 'efua@school.test', { role: 'teacher', assignedClassIds: ['b6a'], assignedSubjectIds: ['math'] }),
  teacherB: user('Yaw Boateng', 'yaw@school.test', { role: 'teacher', assignedClassIds: ['b7a'], assignedSubjectIds: ['eng'] }),
  suspendedTeacher: user('Kwesi Suspended', 'kwesi@school.test', { role: 'teacher', status: 'suspended', assignedClassIds: ['b6a'], assignedSubjectIds: ['math'] }),
  s1: user('Akosua Owusu', 'bs-0001@students.bsems.invalid', { role: 'student', requestedRole: 'student', studentId: 'BS-0001', classId: 'b6a' }),
  s2: user('Kwame Asante', 'bs-0002@students.bsems.invalid', { role: 'student', requestedRole: 'student', studentId: 'BS-0002', classId: 'b6a' }),
  s3: user('Abena Darko', 'bs-0003@students.bsems.invalid', { role: 'student', requestedRole: 'student', studentId: 'BS-0003', classId: 'b7a' }),
  suspendedStudent: user('Esi Suspended', 'bs-0009@students.bsems.invalid', { role: 'student', requestedRole: 'student', status: 'suspended', studentId: 'BS-0009', classId: 'b6a' }),
  pending: user('Pending Person', 'pending@school.test', { role: null, status: 'pending' }),
};

const student = (id, first, last, classId, authUid) => ({
  firstName: first, lastName: last, searchName: `${last} ${first}`.toLowerCase(), gender: 'F',
  dateOfBirth: '2014-05-01', admissionNo: id, currentClassId: classId, currentYearId: 'y2026', authUid,
  status: 'active', ...stamp(),
});

const examBase = (over) => ({
  title: 'Mathematics Class Test 1', instructions: 'Answer all questions.', subjectId: 'math', classId: 'b6a',
  yearId: 'y2026', termId: 't1', ownerUid: 'teacherA', type: 'class_test', studentIds: null, durationMinutes: 30,
  proposedStartsAt: null, proposedEndsAt: null, startsAt: ago(10 * MIN), endsAt: fromNow(120 * MIN),
  totalMarks: 10, questionCount: 2, shuffleQuestions: false, shuffleOptions: false, gradingSchemeId: 'jhs',
  status: 'scheduled', resultStatus: 'none', answersReleased: false, ...stamp(), ...over,
});

export const EXAMS = {
  live: examBase({}),
  future: examBase({ title: 'Future test', startsAt: fromNow(24 * 60 * MIN), endsAt: fromNow(26 * 60 * MIN) }),
  draft: examBase({ title: 'Draft test', status: 'draft', startsAt: null, endsAt: null }),
  otherClass: examBase({ title: 'English test', classId: 'b7a', subjectId: 'eng', ownerUid: 'teacherB' }),
  subset: examBase({ title: 'Resit for BS-0002 only', studentIds: ['BS-0002'] }),
  marking: examBase({ title: 'Marked test', status: 'closed', startsAt: ago(3 * 60 * MIN), endsAt: ago(60 * MIN), resultStatus: 'marking' }),
  publishedExam: examBase({ title: 'Published test', status: 'closed', startsAt: ago(3 * 60 * MIN), endsAt: ago(60 * MIN), resultStatus: 'published', answersReleased: false }),
};

export const result = (examId, studentId, over = {}) => ({
  examId, studentId, classId: 'b6a', subjectId: 'math', termId: 't1', teacherUid: 'teacherA',
  perQuestion: { q1: { awarded: 5, max: 5 } }, autoScore: 5, manualScore: 3, totalScore: 8, maxScore: 10,
  percentage: 80, grade: '1', remark: 'Excellent', absent: false, status: 'final', published: false,
  markedBy: 'teacherA', markedAt: ago(30 * MIN), ...stamp(), ...over,
});

export const attempt = (examId, studentId, uid, over = {}) => ({
  examId, studentId, uid, classId: 'b6a', teacherUid: 'teacherA', status: 'in_progress', startedAt: ago(5 * MIN),
  answers: {}, flagged: [], questionOrder: ['q1', 'q2'], lastSavedAt: ago(5 * MIN), saveCount: 0,
  submittedAt: null, focusLossCount: 0, clientInfo: {}, ...over,
});

/** Wipe the emulator and load the baseline fictional school. */
export async function reset() {
  const e = await getEnv();
  await e.clearFirestore();
  await e.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const b = writeBatch(db);
    for (const [uid, data] of Object.entries(USERS)) b.set(doc(db, 'users', uid), data);
    b.set(doc(db, 'students', 'BS-0001'), student('BS-0001', 'Akosua', 'Owusu', 'b6a', 's1'));
    b.set(doc(db, 'students', 'BS-0002'), student('BS-0002', 'Kwame', 'Asante', 'b6a', 's2'));
    b.set(doc(db, 'students', 'BS-0003'), student('BS-0003', 'Abena', 'Darko', 'b7a', 's3'));
    b.set(doc(db, 'classes', 'b6a'), { name: 'Basic 6 A', level: 6, stage: 'upper_primary', classTeacherUid: 'teacherA', yearId: 'y2026', active: true, ...stamp() });
    b.set(doc(db, 'classes', 'b7a'), { name: 'Basic 7 A', level: 7, stage: 'jhs', classTeacherUid: 'teacherB', yearId: 'y2026', active: true, ...stamp() });
    b.set(doc(db, 'subjects', 'math'), { name: 'Mathematics', code: 'MATH', levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], active: true, ...stamp() });
    b.set(doc(db, 'subjects', 'eng'), { name: 'English Language', code: 'ENG', levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], active: true, ...stamp() });
    b.set(doc(db, 'academicYears', 'y2026'), { label: '2026/2027', startDate: '2026-09-01', endDate: '2027-07-31', status: 'current', ...stamp() });
    b.set(doc(db, 'terms', 't1'), { yearId: 'y2026', name: 'Term 1', startDate: '2026-09-01', endDate: '2026-12-18', status: 'current', ...stamp() });
    b.set(doc(db, 'enrolments', 'y2026_BS-0001'), { yearId: 'y2026', studentId: 'BS-0001', classId: 'b6a', status: 'active', ...stamp() });
    b.set(doc(db, 'enrolments', 'y2026_BS-0003'), { yearId: 'y2026', studentId: 'BS-0003', classId: 'b7a', status: 'active', ...stamp() });
    b.set(doc(db, 'teachingAssignments', 'y2026_teacherA_b6a_math'), { yearId: 'y2026', teacherUid: 'teacherA', classId: 'b6a', subjectId: 'math', active: true, ...stamp() });
    b.set(doc(db, 'teachingAssignments', 'y2026_teacherB_b7a_eng'), { yearId: 'y2026', teacherUid: 'teacherB', classId: 'b7a', subjectId: 'eng', active: true, ...stamp() });
    b.set(doc(db, 'gradingSchemes', 'jhs'), { name: 'JHS example (fictional)', levels: [7, 8, 9], bands: [{ min: 80, max: 100, grade: '1', remark: 'Highest' }], isDefault: true, ...stamp() });
    for (const [id, data] of Object.entries(EXAMS)) b.set(doc(db, 'exams', id), data);
    const paper = { questions: [{ qid: 'q1', type: 'mcq', stem: 'What is 2 + 3?', options: [{ id: 'a', text: '5' }, { id: 'b', text: '6' }], marks: 5 }], mediaIds: [], updatedAt: ago(60 * MIN) };
    const key = { keys: { q1: { correct: 'a' } }, updatedAt: ago(60 * MIN) };
    for (const id of ['live', 'draft', 'otherClass', 'subset', 'publishedExam']) {
      b.set(doc(db, 'examPapers', id), paper);
      b.set(doc(db, 'answerKeys', id), key);
    }
    b.set(doc(db, 'questions', 'qA'), { ownerUid: 'teacherA', subjectId: 'math', level: 6, type: 'mcq', stem: 'What is 2 + 3?', options: [{ id: 'a', text: '5' }], correct: 'a', marks: 1, status: 'ready', ...stamp() });
    b.set(doc(db, 'results', 'publishedExam_BS-0001'), result('publishedExam', 'BS-0001', { published: true }));
    b.set(doc(db, 'results', 'publishedExam_BS-0002'), result('publishedExam', 'BS-0002', { published: true }));
    b.set(doc(db, 'results', 'marking_BS-0001'), result('marking', 'BS-0001'));
    b.set(doc(db, 'attempts', 'publishedExam_BS-0001'), attempt('publishedExam', 'BS-0001', 's1', { status: 'submitted', submittedAt: ago(90 * MIN), startedAt: ago(100 * MIN) }));
    b.set(doc(db, 'notifications', 'nAll'), { title: 'Welcome', body: 'Term begins.', audienceType: 'all', audienceValue: null, kind: 'announcement', createdBy: 'admin', createdAt: ago(MIN), expiresAt: null });
    b.set(doc(db, 'notifications', 'nB6'), { title: 'B6 notice', body: 'Bring rulers.', audienceType: 'class', audienceValue: 'b6a', kind: 'announcement', createdBy: 'teacherA', createdAt: ago(MIN), expiresAt: null });
    b.set(doc(db, 'notifications', 'nB7'), { title: 'B7 notice', body: 'Library day.', audienceType: 'class', audienceValue: 'b7a', kind: 'announcement', createdBy: 'teacherB', createdAt: ago(MIN), expiresAt: null });
    b.set(doc(db, 'settings', 'school'), { name: 'Fictional Basic School', motto: 'Learning together', updatedAt: ago(MIN), lastAuditId: 'seed' });
    b.set(doc(db, 'settings', 'system'), { currentYearId: 'y2026', currentTermId: 't1', allowSelfRegistration: true, autosaveSeconds: 15, maintenanceMode: false, bootstrapLocked: true, updatedAt: ago(MIN), lastAuditId: 'seed' });
    await b.commit();
  });
}

/** Firestore client acting as a seeded user (uid key of USERS), or unauthenticated when uid is null. */
export async function as(uid, tokenOverrides = {}) {
  const e = await getEnv();
  if (uid === null) return e.unauthenticatedContext().firestore();
  const email = USERS[uid]?.email ?? `${uid}@school.test`;
  return e.authenticatedContext(uid, { email, email_verified: true, ...tokenOverrides }).firestore();
}

/** Apply an update together with a matching audit log in one batch (admin pattern). */
export function auditedBatch(db, actorUid, actorRole, targetType, targetId, action = 'test.change') {
  const b = writeBatch(db);
  const auditRef = doc(collection(db, 'auditLogs'));
  b.set(auditRef, { actorUid, actorRole, action, targetType, targetId, summary: 'test', at: serverTimestamp() });
  return { batch: b, auditId: auditRef.id };
}

export async function seed(path, data) {
  const e = await getEnv();
  await e.withSecurityRulesDisabled(async (ctx) => setDoc(doc(ctx.firestore(), ...path.split('/')), data));
}
