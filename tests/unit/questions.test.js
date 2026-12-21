import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateQuestion, normaliseQuestion, compileExam, paperLeaks, countBlanks, seededShuffle, paperQuestion,
} from '../../public/js/core/questions.js';

const base = { subjectId: 'math', level: 6, marks: 2, status: 'ready' };
const Q = {
  mcq: { ...base, type: 'mcq', stem: 'What is 2 + 2?', options: [{ id: 'o1', text: '3' }, { id: 'o2', text: '4' }], correct: 'o2' },
  true_false: { ...base, type: 'true_false', stem: 'The sun is a star.', correct: 'true' },
  multi_response: { ...base, type: 'multi_response', stem: 'Pick even numbers.', options: [{ id: 'o1', text: '2' }, { id: 'o2', text: '3' }, { id: 'o3', text: '4' }], correct: ['o1', 'o3'], partialCredit: true },
  fill_blank: { ...base, type: 'fill_blank', stem: 'Accra is the ___ of Ghana and has a ___.', correct: [{ accepted: ['capital', ' Capital city '] }, { accepted: ['port'] }], caseSensitive: false },
  matching: { ...base, type: 'matching', stem: 'Match the animal to its home.', pairs: [{ left: 'Bird', right: 'Nest' }, { left: 'Bee', right: 'Hive' }, { left: 'Dog', right: 'Kennel' }] },
  short_answer: { ...base, type: 'short_answer', stem: 'Name a primary colour.', acceptedAnswers: ['red', 'blue', 'yellow', 'red'] },
  theory: { ...base, type: 'theory', stem: 'Describe the water cycle.', markingGuide: 'Evaporation, condensation, precipitation (1 mark each).' },
};

test('every question type passes validation when complete', () => {
  for (const [type, q] of Object.entries(Q)) assert.equal(validateQuestion(q), null, type);
});

test('validation explains what is missing for each type', () => {
  assert.equal(validateQuestion({ ...Q.mcq, correct: null }), 'Mark the correct option.');
  assert.equal(validateQuestion({ ...Q.mcq, options: [{ id: 'o1', text: 'A' }] }), 'Add at least two options.');
  assert.equal(validateQuestion({ ...Q.mcq, options: [{ id: 'o1', text: 'A' }, { id: 'o2', text: ' a ' }] }), 'Two options have the same text.');
  assert.equal(validateQuestion({ ...Q.multi_response, correct: ['o1', 'o2', 'o3'] }), 'At least one option must be wrong.');
  assert.equal(validateQuestion({ ...Q.true_false, correct: undefined }), 'Choose whether the statement is true or false.');
  assert.match(validateQuestion({ ...Q.fill_blank, stem: 'No blanks here.' }), /three underscores/);
  assert.equal(validateQuestion({ ...Q.fill_blank, correct: [{ accepted: ['capital'] }] }), 'Give accepted answers for each of the 2 blanks.');
  assert.equal(validateQuestion({ ...Q.fill_blank, correct: [{ accepted: ['x'] }, { accepted: ['  '] }] }), 'Give at least one accepted answer for blank 2.');
  assert.equal(validateQuestion({ ...Q.matching, pairs: [{ left: 'A', right: '1' }, { left: 'B', right: '1' }] }), 'Two answers on the right are the same.');
  assert.match(validateQuestion({ ...Q.short_answer, acceptedAnswers: [] }), /expected answer/);
  assert.match(validateQuestion({ ...Q.theory, markingGuide: '' }), /marking guide/);
  assert.equal(validateQuestion({ ...Q.mcq, marks: 0.25 }), 'Marks must be between 0.5 and 100.');
  assert.equal(validateQuestion({ ...Q.mcq, marks: 1.3 }), 'Marks must be whole or half marks.');
  assert.equal(validateQuestion({ ...Q.mcq, type: 'essay' }), 'Choose a question type.');
});

test('normalising keeps only the fields of the chosen type', () => {
  const tf = normaliseQuestion({ ...Q.true_false, options: [{ id: 'x', text: 'stale' }], acceptedAnswers: ['stale'] });
  assert.deepEqual(tf.options, [{ id: 'true', text: 'True' }, { id: 'false', text: 'False' }]);
  assert.deepEqual(tf.acceptedAnswers, []);
  const fb = normaliseQuestion(Q.fill_blank);
  assert.deepEqual(fb.correct, [{ accepted: ['capital', 'Capital city'] }, { accepted: ['port'] }]);
  assert.deepEqual(fb.acceptedAnswers, ['capital', 'Capital city']);
  const m = normaliseQuestion(Q.matching);
  assert.deepEqual(m.correct, { l1: 'r1', l2: 'r2', l3: 'r3' });
  assert.deepEqual(normaliseQuestion(Q.short_answer).acceptedAnswers, ['red', 'blue', 'yellow']);
  assert.equal(normaliseQuestion(Q.mcq).partialCredit, false);
  assert.equal(normaliseQuestion(Q.multi_response).partialCredit, true);
});

test('compiled paper contains no answers; the key has them all', () => {
  const qs = Object.entries(Q).map(([type, q]) => ({ id: `q-${type}`, ...normaliseQuestion(q), mediaId: type === 'mcq' ? 'img1' : null }));
  const { paper, key, totalMarks, questionCount } = compileExam(qs);
  assert.deepEqual(paperLeaks(paper), []);
  assert.equal(questionCount, 7);
  assert.equal(totalMarks, 14);
  assert.deepEqual(paper.mediaIds, ['img1']);
  assert.equal(key['q-mcq'].correct, 'o2');
  assert.deepEqual(key['q-matching'].correct, { l1: 'r1', l2: 'r2', l3: 'r3' });
  assert.equal(key['q-theory'].markingGuide, Q.theory.markingGuide);
  const fb = paper.questions.find((q) => q.qid === 'q-fill_blank');
  assert.equal(fb.blanks, 2);
  const serialised = JSON.stringify(paper);
  // Matching answers are shown to pupils (only their pairing is secret); everything else stays out.
  for (const secret of ['capital', 'port', 'Evaporation', 'yellow']) assert.ok(!serialised.includes(secret), `paper leaks ${secret}`);
});

test('matching: the right-hand column is never in answer order', () => {
  for (let i = 0; i < 50; i++) {
    const q = normaliseQuestion(Q.matching);
    const p = paperQuestion(`qid-${i}`, q);
    assert.notDeepEqual(p.right.map((r) => r.id), q.pairs.map((x) => x.rightId));
    assert.deepEqual([...p.right.map((r) => r.id)].sort(), ['r1', 'r2', 'r3']);
    assert.deepEqual(p.left.map((l) => l.id), ['l1', 'l2', 'l3']);
  }
});

test('helpers: blanks, deterministic shuffle, duplicate questions refused', () => {
  assert.equal(countBlanks('a ___ b _____ c __ d'), 2);
  assert.deepEqual(seededShuffle([1, 2, 3, 4, 5], 'x'), seededShuffle([1, 2, 3, 4, 5], 'x'));
  assert.deepEqual([...seededShuffle([1, 2, 3, 4, 5], 'y')].sort(), [1, 2, 3, 4, 5]);
  const q = { id: 'a', ...normaliseQuestion(Q.mcq) };
  assert.throws(() => compileExam([q, q]), /twice/);
});
