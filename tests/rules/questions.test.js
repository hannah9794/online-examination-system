// Question bank and images (risk S2 for the bank, S8 for uploads).
import { test, beforeEach, after } from 'node:test';
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp } from 'firebase/firestore';
import { reset, cleanup, as } from './fixture.js';

beforeEach(reset);
after(cleanup);

const question = (over = {}) => ({
  ownerUid: 'teacherA', subjectId: 'math', level: 6, topic: 'Addition', difficulty: 'easy', type: 'mcq',
  stem: 'What is 4 + 4?', mediaId: null, options: [{ id: 'a', text: '8' }, { id: 'b', text: '9' }], correct: 'a',
  marks: 1, status: 'ready', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over,
});
const PNG_1PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const media = (over = {}) => ({ ownerUid: 'teacherA', dataUrl: PNG_1PX, alt: 'A red dot', width: 1, height: 1, bytes: 70, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...over });

test('a teacher creates questions in their assigned subject', async () => {
  await assertSucceeds(setDoc(doc(await as('teacherA'), 'questions', 'q-new'), question()));
});

test('questions outside the assigned subject, for another owner, or invalid are refused', async () => {
  const t = await as('teacherA');
  await assertFails(setDoc(doc(t, 'questions', 'q1'), question({ subjectId: 'eng' })));
  await assertFails(setDoc(doc(t, 'questions', 'q2'), question({ ownerUid: 'teacherB' })));
  await assertFails(setDoc(doc(t, 'questions', 'q3'), question({ type: 'essay' })));
  await assertFails(setDoc(doc(t, 'questions', 'q4'), question({ marks: 0 })));
  await assertFails(setDoc(doc(t, 'questions', 'q5'), question({ stem: '' })));
  await assertFails(setDoc(doc(t, 'questions', 'q6'), question({ level: 12 })));
});

test('S2: students can never read the question bank (it contains answers)', async () => {
  const s = await as('s1');
  await assertFails(getDoc(doc(s, 'questions', 'qA')));
  await assertFails(getDocs(collection(s, 'questions')));
});

test('teachers see their own questions and those of subjects they teach only', async () => {
  await assertSucceeds(getDoc(doc(await as('teacherA'), 'questions', 'qA')));
  await assertFails(getDoc(doc(await as('teacherB'), 'questions', 'qA')));
  await assertSucceeds(getDocs(query(collection(await as('teacherA'), 'questions'), where('subjectId', '==', 'math'))));
  await assertFails(getDocs(query(collection(await as('teacherB'), 'questions'), where('subjectId', '==', 'math'))));
});

test('only the owner (or an admin) edits or deletes a question; ownership is fixed', async () => {
  const t = await as('teacherA');
  await assertSucceeds(updateDoc(doc(t, 'questions', 'qA'), { stem: 'What is 3 + 2?', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(t, 'questions', 'qA'), { ownerUid: 'teacherB', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(await as('teacherB'), 'questions', 'qA'), { stem: 'x', updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(await as('teacherB'), 'questions', 'qA')));
  await assertSucceeds(deleteDoc(doc(await as('admin'), 'questions', 'qA')));
});

test('images: staff upload validated raster data URLs; SVG and scripts are refused', async () => {
  const t = await as('teacherA');
  await assertSucceeds(setDoc(doc(t, 'media', 'm1'), media()));
  await assertFails(setDoc(doc(t, 'media', 'm2'), media({ dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })));
  await assertFails(setDoc(doc(t, 'media', 'm3'), media({ dataUrl: 'javascript:alert(1)' })));
  await assertFails(setDoc(doc(t, 'media', 'm4'), media({ alt: '' })));
  await assertFails(setDoc(doc(t, 'media', 'm5'), media({ dataUrl: 'data:image/png;base64,' + 'A'.repeat(400000) })));
  await assertFails(setDoc(doc(await as('s1'), 'media', 'm6'), media({ ownerUid: 's1' })));
});

test('images are readable by active users and cannot be modified', async () => {
  await setDoc(doc(await as('teacherA'), 'media', 'm1'), media());
  await assertSucceeds(getDoc(doc(await as('s1'), 'media', 'm1')));
  await assertFails(getDoc(doc(await as('suspendedStudent'), 'media', 'm1')));
  await assertFails(updateDoc(doc(await as('teacherA'), 'media', 'm1'), { alt: 'changed' }));
  await assertFails(deleteDoc(doc(await as('teacherB'), 'media', 'm1')));
  await assertSucceeds(deleteDoc(doc(await as('teacherA'), 'media', 'm1')));
});
