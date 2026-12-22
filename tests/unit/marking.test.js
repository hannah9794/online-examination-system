import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normaliseText, markQuestion, totals, buildResult, applyMark, pendingOf, submitBlockers, questionStats, floor2,
} from '../../public/js/core/marking.js';
import { normaliseQuestion, compileExam } from '../../public/js/core/questions.js';
import { gradeFor } from '../../public/js/core/grading.js';
import { DEFAULT_GRADING_SCHEMES } from '../../public/js/config/grading-defaults.js';

const [primary, jhs] = DEFAULT_GRADING_SCHEMES;
const base = { subjectId: 'math', level: 6, status: 'ready', marks: 2 };
const BANK = [
  { id: 'mc', ...base, type: 'mcq', stem: 'Pick', options: [{ id: 'o1', text: 'A' }, { id: 'o2', text: 'B' }], correct: 'o2' },
  { id: 'tf', ...base, type: 'true_false', stem: 'True?', correct: 'false', marks: 1 },
  { id: 'mr', ...base, type: 'multi_response', stem: 'Even?', options: [{ id: 'o1', text: '2' }, { id: 'o2', text: '3' }, { id: 'o3', text: '4' }, { id: 'o4', text: '6' }], correct: ['o1', 'o3', 'o4'], marks: 3 },
  { id: 'mp', ...base, type: 'multi_response', stem: 'Even (partial)?', options: [{ id: 'o1', text: '2' }, { id: 'o2', text: '3' }, { id: 'o3', text: '4' }, { id: 'o4', text: '6' }], correct: ['o1', 'o3', 'o4'], partialCredit: true, marks: 3 },
  { id: 'fb', ...base, type: 'fill_blank', stem: 'The capital is ___ and the river is ___.', correct: [{ accepted: ['Accra'] }, { accepted: ['Volta', 'the Volta'] }] },
  { id: 'fc', ...base, type: 'fill_blank', stem: 'Code: ___', correct: [{ accepted: ['AbC'] }], caseSensitive: true, marks: 1 },
  { id: 'ma', ...base, type: 'matching', stem: 'Match', pairs: [{ left: 'One', right: '1' }, { left: 'Two', right: '2' }, { left: 'Three', right: '3' }], marks: 3 },
  { id: 'sa', ...base, type: 'short_answer', stem: 'Shape with 3 sides?', acceptedAnswers: ['triangle'] },
  { id: 'th', ...base, type: 'theory', stem: 'Explain.', markingGuide: 'Two points', marks: 4 },
].map(({ id, ...q }) => ({ id, ...normaliseQuestion(q) }));
const { paper, key: keys, totalMarks } = compileExam(BANK);
const Q = Object.fromEntries(paper.questions.map((q) => [q.qid, q]));
const mark = (qid, answer) => markQuestion(Q[qid], keys[qid], answer);

test('text is compared after trimming, collapsing spaces, Unicode normalising and (usually) ignoring case', () => {
  assert.equal(normaliseText('  The   Volta \n'), 'the volta');
  assert.equal(normaliseText('ＡＢＣ'), 'abc', 'full-width letters');
  assert.equal(normaliseText(' AbC ', true), 'AbC');
  assert.equal(normaliseText(null), '');
});

test('multiple choice and true/false: exact match only', () => {
  assert.deepEqual(mark('mc', 'o2'), { awarded: 2, max: 2, auto: true, marked: true });
  assert.equal(mark('mc', 'o1').awarded, 0);
  assert.equal(mark('tf', 'false').awarded, 1);
  assert.equal(mark('tf', 'true').awarded, 0);
});

test('multiple response: all-or-nothing by default, partial credit (right − wrong, floor 0) when enabled', () => {
  assert.equal(mark('mr', ['o4', 'o1', 'o3']).awarded, 3, 'order does not matter');
  assert.equal(mark('mr', ['o1', 'o3']).awarded, 0, 'missing one');
  assert.equal(mark('mr', ['o1', 'o2', 'o3', 'o4']).awarded, 0, 'one wrong extra');
  assert.equal(mark('mp', ['o1', 'o3', 'o4']).awarded, 3);
  assert.equal(mark('mp', ['o1', 'o3']).awarded, 2, '2 right of 3');
  assert.equal(mark('mp', ['o1']).awarded, 1);
  assert.equal(mark('mp', ['o1', 'o2']).awarded, 0, '1 right − 1 wrong');
  assert.equal(mark('mp', ['o2']).awarded, 0, 'never below 0');
  assert.equal(mark('mp', ['o1', 'o2', 'o3', 'o4']).awarded, 2, '3 right − 1 wrong = 2 of 3');
});

test('fill in the blank: per blank, normalised, alternatives accepted, optional case-sensitivity', () => {
  assert.equal(mark('fb', ['  accra ', 'THE   volta']).awarded, 2);
  assert.equal(mark('fb', ['Accra', 'Niger']).awarded, 1);
  assert.equal(mark('fb', ['Kumasi', '']).awarded, 0);
  assert.equal(mark('fc', ['AbC']).awarded, 1);
  assert.equal(mark('fc', ['abc']).awarded, 0, 'case-sensitive blank');
});

test('matching: credit per correct pair', () => {
  assert.equal(mark('ma', { l1: 'r1', l2: 'r2', l3: 'r3' }).awarded, 3);
  assert.equal(mark('ma', { l1: 'r1', l2: 'r3', l3: 'r2' }).awarded, 1);
  assert.equal(mark('ma', { l1: 'r2' }).awarded, 0);
});

test('short answer is only a suggestion; theory waits for the teacher; blank answers score 0 with nothing to confirm', () => {
  assert.deepEqual(mark('sa', ' Triangle '), { awarded: 2, max: 2, auto: false, marked: false, suggested: true, note: 'Matches an accepted answer' });
  assert.equal(mark('sa', 'square').awarded, 0);
  assert.equal(mark('sa', 'square').marked, false);
  assert.deepEqual(mark('th', 'Because…'), { awarded: 0, max: 4, auto: false, marked: false });
  for (const [qid, blank] of [['th', ''], ['sa', undefined], ['fb', ['', ' ']], ['ma', {}], ['mr', []]]) {
    const m = mark(qid, blank);
    assert.deepEqual([m.awarded, m.marked], [0, true], qid);
  }
});

test('partial marks never add up to more than the question is worth', () => {
  const third = { qid: 'x', type: 'matching', marks: 1 };
  const m = markQuestion(third, { correct: { a: '1', b: '2', c: '3' } }, { a: '1', b: '2', c: '3' });
  assert.equal(m.awarded, 1);
  assert.equal(markQuestion(third, { correct: { a: '1', b: '2', c: '3' } }, { a: '1', b: '2' }).awarded, 0.66);
  assert.equal(floor2(0.1 + 0.2), 0.3, 'floating-point noise does not cost a hundredth');
});

const FULL = { mc: 'o2', tf: 'false', mr: ['o1', 'o3', 'o4'], mp: ['o1', 'o3'], fb: ['Accra', 'Volta'], fc: ['AbC'], ma: { l1: 'r1', l2: 'r2', l3: 'r3' }, sa: 'triangle', th: 'Two good points.' };

test('a whole result: objective marks are automatic, the rest waits; totals, percentage and grade follow the scheme', () => {
  assert.equal(totalMarks, 21);
  const r = buildResult({ paper, keys, attempt: { status: 'submitted', answers: FULL }, maxScore: totalMarks, scheme: primary });
  assert.equal(r.autoScore, 2 + 1 + 3 + 2 + 2 + 1 + 3, 'partial credit gives 2 of 3 on mp');
  assert.equal(r.manualScore, 2, 'the short-answer suggestion counts until changed');
  assert.equal(r.totalScore, r.autoScore + r.manualScore);
  assert.equal(r.status, 'draft');
  assert.equal(pendingOf(r), 2);
  assert.equal(r.percentage, 76.2);
  assert.equal(r.grade, gradeFor(76.2, primary).grade);

  let next = applyMark({ ...r }, 'sa', { awarded: 2 }, totalMarks, primary);
  next = applyMark({ ...r, ...next }, 'th', { awarded: 3.5, comment: ' Good, but give an example. ' }, totalMarks, primary);
  assert.equal(next.status, 'final');
  assert.equal(next.manualScore, 5.5);
  assert.equal(next.totalScore, 19.5);
  assert.equal(next.percentage, 92.9);
  assert.equal(next.grade, 'A');
  assert.equal(next.perQuestion.th.comment, 'Good, but give an example.');
  assert.throws(() => applyMark(next, 'th', { awarded: 5 }, totalMarks, primary), /from 0 to 4/);
  assert.throws(() => applyMark(next, 'th', { awarded: -1 }, totalMarks, primary), /from 0 to 4/);

  // The JHS scheme gives a different grade for the same score.
  const j = buildResult({ paper, keys, attempt: { status: 'submitted', answers: FULL }, maxScore: totalMarks, scheme: jhs });
  assert.equal(j.grade, gradeFor(76.2, jhs).grade);
  assert.notEqual(j.grade, r.grade);
});

test('re-running automatic marking keeps the teacher’s marks, overrides and comments', () => {
  const first = buildResult({ paper, keys, attempt: { status: 'submitted', answers: FULL }, maxScore: totalMarks, scheme: primary });
  let r = { ...first, ...applyMark(first, 'th', { awarded: 4 }, totalMarks, primary) };
  r = { ...r, ...applyMark(r, 'sa', { awarded: 1, comment: 'Spelling' }, totalMarks, primary) };
  r = { ...r, ...applyMark(r, 'mc', { awarded: 1, comment: 'Accepted both' }, totalMarks, primary) };
  assert.deepEqual([r.perQuestion.mc.auto, r.perQuestion.mc.override], [false, true], 'an override becomes a teacher mark');
  r = { ...r, ...applyMark(r, 'tf', { awarded: 1, comment: 'Well done' }, totalMarks, primary) };
  assert.equal(r.perQuestion.tf.auto, true, 'a comment alone does not make it an override');

  const again = buildResult({ paper, keys, attempt: { status: 'submitted', answers: FULL }, previous: r, maxScore: totalMarks, scheme: primary });
  assert.deepEqual([again.perQuestion.th.awarded, again.perQuestion.sa.awarded, again.perQuestion.sa.comment], [4, 1, 'Spelling']);
  assert.deepEqual([again.perQuestion.mc.awarded, again.perQuestion.mc.comment], [1, 'Accepted both']);
  assert.equal(again.perQuestion.tf.comment, 'Well done');
  assert.equal(again.status, 'final');
  assert.equal(again.totalScore, r.totalScore);
});

test('no handed-in attempt means absent with 0; timed-out attempts are marked like hand-ins', () => {
  for (const attempt of [null, { status: 'in_progress', answers: FULL }]) {
    const r = buildResult({ paper, keys, attempt, maxScore: totalMarks, scheme: jhs });
    assert.deepEqual([r.absent, r.totalScore, r.status, r.percentage], [true, 0, 'final', 0]);
  }
  const t = buildResult({ paper, keys, attempt: { status: 'timed_out', answers: { mc: 'o2' } }, maxScore: totalMarks, scheme: jhs });
  assert.deepEqual([t.absent, t.autoScore, t.status], [false, 2, 'final'], 'unanswered short and theory need no marking');
  assert.equal(totals({}, 10).status, 'final');
});

test('submitting for approval needs an ended window, no one writing, a result for every pupil, and nothing left to mark', () => {
  const ts = (ms) => ({ toMillis: () => ms });
  const roll = [{ id: 'A' }, { id: 'B' }, { id: 'C' }];
  const exam = { resultStatus: 'marking', endsAt: ts(1000) };
  assert.deepEqual(submitBlockers({ exam, roll, attempts: [], results: roll.map((s) => ({ studentId: s.id, status: 'final' })), now: 2000 }), []);
  const blockers = submitBlockers({
    exam: { resultStatus: 'none', endsAt: ts(5000) }, roll, now: 2000,
    attempts: [{ status: 'in_progress' }], results: [{ studentId: 'A', status: 'draft' }],
  });
  assert.deepEqual(submitBlockers({ exam: { ...exam, status: 'closed', endsAt: ts(9000) }, roll, attempts: [], results: roll.map((s) => ({ studentId: s.id, status: 'final' })), now: 2000 }), [],
    'an examination the administrator closed early counts as ended');
  assert.equal(blockers.length, 5);
  assert.match(blockers.join(' '), /not been started.*not ended.*1 pupil is still writing.*2 pupils have no result.*1 result needs manual marking/);
});

test('question statistics: average, facility and full/some/none counts, absent pupils left out', () => {
  const results = [
    buildResult({ paper, keys, attempt: { status: 'submitted', answers: FULL }, maxScore: totalMarks }),
    buildResult({ paper, keys, attempt: { status: 'submitted', answers: { mc: 'o1', ma: { l1: 'r1' } } }, maxScore: totalMarks }),
    buildResult({ paper, keys, attempt: null, maxScore: totalMarks }),
  ];
  const stats = Object.fromEntries(questionStats(paper, results).map((s) => [s.qid, s]));
  assert.deepEqual([stats.mc.count, stats.mc.mean, stats.mc.facility, stats.mc.full, stats.mc.none], [2, 1, 50, 1, 1]);
  assert.deepEqual([stats.ma.mean, stats.ma.some, stats.ma.facility], [2, 1, 66.7]);
  assert.equal(stats.th.number, 9);
});
