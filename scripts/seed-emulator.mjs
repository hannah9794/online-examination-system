// Loads a FICTIONAL demonstration school into the LOCAL Firebase emulators.
// Every name, number and account below is invented. It never touches a real project.
//
//   Terminal 1:  npm run emulators
//   Terminal 2:  npm run seed
//
// Demo sign-ins (emulator only) are printed at the end.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { Timestamp, doc, writeBatch, setLogLevel } from 'firebase/firestore';

const PROJECT_ID = 'demo-bsems';
const AUTH = 'http://127.0.0.1:9099';
const DEMO_PASSWORD = 'Demo-pass-2026';
const now = Date.now();
const MIN = 60 * 1000;
const at = (offsetMs) => Timestamp.fromMillis(now + offsetMs);
const stamp = { createdAt: at(-7 * 24 * 60 * MIN), updatedAt: at(-7 * 24 * 60 * MIN) };

if (!PROJECT_ID.startsWith('demo-')) throw new Error('Refusing to seed a non-demo project.');
setLogLevel('silent');

// ------------------------------------------------------------------ reference data
const YEAR = 'y2026';
const TERM = 't2026-1';
const CLASSES = Array.from({ length: 9 }, (_, i) => {
  const level = i + 1;
  return { id: `b${level}a`, name: `Basic ${level} A`, level, stage: level <= 3 ? 'lower_primary' : level <= 6 ? 'upper_primary' : 'jhs' };
});
const SUBJECTS = [
  { id: 'eng', name: 'English Language', code: 'ENG' },
  { id: 'math', name: 'Mathematics', code: 'MATH' },
  { id: 'sci', name: 'Science', code: 'SCI' },
  { id: 'soc', name: 'Social Studies', code: 'SOC' },
  { id: 'comp', name: 'Computing', code: 'COMP' },
  { id: 'rme', name: 'Religious and Moral Education', code: 'RME' },
];

// Example grading bands for demonstration only — to be replaced with the school's official scheme.
const GRADING = [
  { id: 'primary-example', name: 'Primary example (fictional)', levels: [1, 2, 3, 4, 5, 6], bands: [
    { min: 80, max: 100, grade: 'A', remark: 'Advanced' }, { min: 70, max: 79.99, grade: 'P', remark: 'Proficient' },
    { min: 60, max: 69.99, grade: 'AP', remark: 'Approaching proficiency' }, { min: 50, max: 59.99, grade: 'D', remark: 'Developing' },
    { min: 0, max: 49.99, grade: 'B', remark: 'Beginning' }] },
  { id: 'jhs-example', name: 'JHS example (fictional)', levels: [7, 8, 9], bands: [
    { min: 80, max: 100, grade: '1', remark: 'Highest' }, { min: 70, max: 79.99, grade: '2', remark: 'Higher' },
    { min: 60, max: 69.99, grade: '3', remark: 'High' }, { min: 55, max: 59.99, grade: '4', remark: 'High average' },
    { min: 50, max: 54.99, grade: '5', remark: 'Average' }, { min: 45, max: 49.99, grade: '6', remark: 'Low average' },
    { min: 40, max: 44.99, grade: '7', remark: 'Low' }, { min: 35, max: 39.99, grade: '8', remark: 'Lower' },
    { min: 0, max: 34.99, grade: '9', remark: 'Lowest' }] },
];

// ------------------------------------------------------------------ people (all fictional)
const STAFF = [
  { uid: 'demo-admin', name: 'Adwoa Demo-Admin', email: 'admin@demo.bsems.test', role: 'admin' },
  { uid: 'demo-teacher-1', name: 'Kojo Mensah', email: 'k.mensah@demo.bsems.test', role: 'teacher', assign: [['b6a', 'math'], ['b6a', 'sci'], ['b9a', 'math']] },
  { uid: 'demo-teacher-2', name: 'Abena Owusu', email: 'a.owusu@demo.bsems.test', role: 'teacher', assign: [['b4a', 'eng'], ['b6a', 'eng'], ['b9a', 'eng']] },
  { uid: 'demo-teacher-3', name: 'Yaw Asare', email: 'y.asare@demo.bsems.test', role: 'teacher', assign: [['b9a', 'sci'], ['b9a', 'soc'], ['b9a', 'comp']] },
];
const FIRST = ['Ama', 'Kofi', 'Esi', 'Kwame', 'Akua', 'Yaw', 'Efua', 'Kwabena', 'Adjoa', 'Kwaku', 'Afua', 'Kojo'];
const LAST = ['Boateng', 'Agyeman', 'Darko', 'Ofori', 'Appiah', 'Asante', 'Owusu', 'Mensah', 'Addo', 'Quaye'];
const STUDENTS = [];
let n = 1;
for (const classId of ['b4a', 'b6a', 'b9a']) {
  for (let i = 0; i < 6; i++, n++) {
    const id = `BS-2026-${String(n).padStart(4, '0')}`;
    STUDENTS.push({
      id, classId, first: FIRST[(n * 5) % FIRST.length], last: LAST[(n * 3) % LAST.length], gender: n % 2 ? 'F' : 'M',
      uid: `demo-student-${n}`, email: `${id.toLowerCase()}@students.bsems.invalid`,
    });
  }
}
// One pending account request, to demonstrate approvals.
const PENDING = { uid: 'demo-pending', name: 'Pending Teacher', email: 'pending@demo.bsems.test' };

// ------------------------------------------------------------------ auth emulator
async function createAuthUser({ uid, email, name }) {
  const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}/accounts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: uid, email, password: DEMO_PASSWORD, displayName: name, emailVerified: true }),
  });
  if (!res.ok) throw new Error(`Auth emulator refused ${email}: ${res.status} ${await res.text()}`);
}

async function main() {
  try {
    await fetch(`${AUTH}/`);
  } catch {
    throw new Error('Auth emulator not reachable on 127.0.0.1:9099. Start it first with: npm run emulators');
  }
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT_ID}/accounts`, { method: 'DELETE' });
  for (const s of STAFF) await createAuthUser(s);
  for (const s of STUDENTS) await createAuthUser({ uid: s.uid, email: s.email, name: `${s.first} ${s.last}` });
  await createAuthUser(PENDING);

  const env = await initializeTestEnvironment({ projectId: PROJECT_ID, firestore: { host: '127.0.0.1', port: 8080 } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    let batch = writeBatch(db);
    let count = 0;
    const put = async (path, data) => {
      batch.set(doc(db, ...path.split('/')), data);
      if (++count % 400 === 0) { await batch.commit(); batch = writeBatch(db); }
    };

    await put('settings/school', { name: 'Demo Basic School (fictional)', motto: 'Knowledge and character', address: 'P.O. Box 0, Demo Town', district: 'Demo District', region: 'Demo Region', phone: null, email: null, logoMediaId: null, lastAuditId: 'seed', updatedAt: at(0) });
    await put('settings/system', { currentYearId: YEAR, currentTermId: TERM, allowSelfRegistration: true, autosaveSeconds: 15, maintenanceMode: false, bootstrapLocked: true, lastAuditId: 'seed', updatedAt: at(0) });
    await put(`academicYears/${YEAR}`, { label: '2026/2027', startDate: '2026-09-08', endDate: '2027-07-30', status: 'current', ...stamp });
    await put(`terms/${TERM}`, { yearId: YEAR, name: 'Term 1', startDate: '2026-09-08', endDate: '2026-12-18', status: 'current', ...stamp });
    for (const c of CLASSES) await put(`classes/${c.id}`, { name: c.name, level: c.level, stage: c.stage, classTeacherUid: null, yearId: YEAR, active: true, ...stamp });
    for (const s of SUBJECTS) await put(`subjects/${s.id}`, { name: s.name, code: s.code, levels: [1, 2, 3, 4, 5, 6, 7, 8, 9], active: true, ...stamp });
    for (const g of GRADING) await put(`gradingSchemes/${g.id}`, { name: g.name, levels: g.levels, bands: g.bands, isDefault: true, ...stamp });

    for (const s of STAFF) {
      const classIds = [...new Set((s.assign ?? []).map(([c]) => c))];
      const subjectIds = [...new Set((s.assign ?? []).map(([, sub]) => sub))];
      await put(`users/${s.uid}`, { displayName: s.name, email: s.email, searchName: s.name.toLowerCase(), requestedRole: 'teacher', role: s.role, status: 'active', assignedClassIds: classIds, assignedSubjectIds: subjectIds, staffNo: null, phone: null, mustChangePassword: false, ...stamp });
      for (const [classId, subjectId] of s.assign ?? []) {
        await put(`teachingAssignments/${YEAR}_${s.uid}_${classId}_${subjectId}`, { yearId: YEAR, teacherUid: s.uid, classId, subjectId, active: true, ...stamp });
      }
    }
    await put(`users/${PENDING.uid}`, { displayName: PENDING.name, email: PENDING.email, searchName: PENDING.name.toLowerCase(), requestedRole: 'teacher', role: null, status: 'pending', ...stamp });

    for (const s of STUDENTS) {
      const name = `${s.first} ${s.last}`;
      await put(`students/${s.id}`, { firstName: s.first, lastName: s.last, otherNames: null, searchName: `${s.last} ${s.first}`.toLowerCase(), gender: s.gender, dateOfBirth: null, admissionNo: s.id, currentClassId: s.classId, currentYearId: YEAR, authUid: s.uid, guardianName: null, guardianPhone: null, status: 'active', ...stamp });
      await put(`enrolments/${YEAR}_${s.id}`, { yearId: YEAR, studentId: s.id, classId: s.classId, status: 'active', ...stamp });
      await put(`users/${s.uid}`, { displayName: name, email: s.email, searchName: name.toLowerCase(), requestedRole: 'student', role: 'student', status: 'active', studentId: s.id, classId: s.classId, mustChangePassword: false, ...stamp });
    }

    // A Basic 6 Mathematics test that is open right now, one upcoming, one draft.
    const T1 = 'demo-teacher-1';
    const mathQs = [
      { qid: 'q1', type: 'mcq', stem: 'What is 12 × 3?', options: [{ id: 'a', text: '36' }, { id: 'b', text: '32' }, { id: 'c', text: '15' }, { id: 'd', text: '39' }], marks: 2, correct: 'a' },
      { qid: 'q2', type: 'true_false', stem: 'A triangle has four sides.', options: [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }], marks: 1, correct: 'false' },
      { qid: 'q3', type: 'fill_blank', stem: 'Half of 50 is ___.', marks: 2, correct: null, acceptedAnswers: ['25', 'twenty-five', 'twenty five'] },
      { qid: 'q4', type: 'short_answer', stem: 'Name the shape with six equal sides.', marks: 2, correct: null, acceptedAnswers: ['hexagon', 'regular hexagon'] },
      { qid: 'q5', type: 'theory', stem: 'Explain, in your own words, how you would share 24 oranges equally among 6 children.', marks: 3, correct: null, markingGuide: '24 ÷ 6 = 4 each (2 marks); clear explanation (1 mark).' },
    ];
    for (const q of mathQs) {
      await put(`questions/demo-${q.qid}`, { ownerUid: T1, subjectId: 'math', level: 6, topic: 'Number and shape', difficulty: 'easy', type: q.type, stem: q.stem, mediaId: null, options: q.options ?? [], pairs: [], correct: q.correct, acceptedAnswers: q.acceptedAnswers ?? [], caseSensitive: false, marks: q.marks, markingGuide: q.markingGuide ?? null, partialCredit: false, status: 'ready', ...stamp });
    }
    const paper = { questions: mathQs.map(({ correct, acceptedAnswers, markingGuide, ...pub }) => pub), mediaIds: [], updatedAt: at(0) };
    const key = { keys: Object.fromEntries(mathQs.map((q) => [q.qid, { correct: q.correct, acceptedAnswers: q.acceptedAnswers ?? [], caseSensitive: false, partialCredit: false, markingGuide: q.markingGuide ?? null }])), updatedAt: at(0) };
    const exam = (over) => ({ title: 'Basic 6 Mathematics — Class Test 1', instructions: 'Answer all questions. You have 30 minutes. Your answers are saved automatically.', subjectId: 'math', classId: 'b6a', yearId: YEAR, termId: TERM, ownerUid: T1, type: 'class_test', studentIds: null, durationMinutes: 30, proposedStartsAt: null, proposedEndsAt: null, startsAt: at(-5 * MIN), endsAt: at(3 * 60 * MIN), totalMarks: 10, questionCount: 5, shuffleQuestions: false, shuffleOptions: true, gradingSchemeId: 'primary-example', status: 'scheduled', resultStatus: 'none', answersReleased: false, reviewNote: null, approvedBy: 'demo-admin', approvedAt: at(-60 * MIN), lastAuditId: 'seed', ...stamp, ...over });
    await put('exams/demo-live', exam({}));
    await put('exams/demo-upcoming', exam({ title: 'Basic 6 Mathematics — Class Test 2', startsAt: at(3 * 24 * 60 * MIN), endsAt: at(3 * 24 * 60 * MIN + 2 * 60 * MIN) }));
    await put('exams/demo-draft', exam({ title: 'Basic 9 Mathematics — Mock (draft)', classId: 'b9a', gradingSchemeId: 'jhs-example', status: 'draft', startsAt: null, endsAt: null, approvedBy: null, approvedAt: null }));
    for (const id of ['demo-live', 'demo-upcoming', 'demo-draft']) { await put(`examPapers/${id}`, paper); await put(`answerKeys/${id}`, key); }

    await put('notifications/demo-welcome', { title: 'Welcome to BSEMS', body: 'This is a demonstration school with fictional data.', audienceType: 'all', audienceValue: null, kind: 'announcement', createdBy: 'demo-admin', createdAt: at(-MIN), expiresAt: null });
    await put('notifications/demo-b6', { title: 'Mathematics test today', body: 'Basic 6 A: Class Test 1 is open now.', audienceType: 'class', audienceValue: 'b6a', kind: 'announcement', createdBy: T1, createdAt: at(-MIN), expiresAt: null });
    await batch.commit();
    console.log(`Wrote ${count} Firestore documents.`);
  });
  await env.cleanup();

  console.log('\nFictional demo accounts (LOCAL EMULATOR ONLY), password for all:', DEMO_PASSWORD);
  for (const s of STAFF) console.log(`  ${s.role.padEnd(8)} ${s.email}`);
  console.log(`  student  ${STUDENTS[6].email}  (Basic 6 A — has an open test)`);
  console.log(`  pending  ${PENDING.email}`);
  console.log(`  …and ${STUDENTS.length} students in total (bs-2026-0001 … bs-2026-${String(STUDENTS.length).padStart(4, '0')})`);
}

main().catch((err) => { console.error(err.message); process.exit(1); });
