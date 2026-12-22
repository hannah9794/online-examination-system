import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deadlineOf, clockOffset, timeLeft, arrangePaper, isAnswered, cleanAnswers, progress, recover, referenceCode,
} from '../../public/js/core/exam-session.js';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 21, 9);

test('deadline is the earlier of start + duration and the window close', () => {
  const exam = { durationMinutes: 30, endsAt: new Date(T0 + 60 * MIN) };
  assert.equal(deadlineOf({ startedAt: new Date(T0) }, exam), T0 + 30 * MIN);
  assert.equal(deadlineOf({ startedAt: new Date(T0 + 45 * MIN) }, exam), T0 + 60 * MIN, 'late starters get less time');
  assert.equal(deadlineOf({ startedAt: null }, exam), null);
});

test('timer uses the server clock offset, not the device clock', () => {
  // Device clock is 20 minutes slow: it sent at 08:40:00 and got the answer at 08:40:02 (device),
  // and the server stamped 09:00:01.
  const offset = clockOffset(T0 + 1000, T0 - 20 * MIN, T0 - 20 * MIN + 2000);
  assert.equal(offset, 20 * MIN);
  const deadline = T0 + 30 * MIN;
  assert.equal(timeLeft(deadline, T0 - 20 * MIN, offset), 30 * MIN, 'a slow device still sees 30 minutes');
  assert.equal(timeLeft(deadline, T0 - 20 * MIN, 0), 50 * MIN, 'without the offset it would show 50');
  assert.equal(timeLeft(deadline, T0 + 40 * MIN, 0), 0, 'never negative');
});

const paper = { questions: [
  { qid: 'q1', type: 'mcq', options: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] },
  { qid: 'q2', type: 'true_false', options: [{ id: 'true' }, { id: 'false' }] },
  { qid: 'q3', type: 'fill_blank', blanks: 2 },
  { qid: 'q4', type: 'matching', left: [], right: [] },
  { qid: 'q5', type: 'short_answer' },
  { qid: 'q6', type: 'theory' },
  { qid: 'q7', type: 'multi_response', options: [{ id: 'x' }, { id: 'y' }, { id: 'z' }] },
] };

test('paper order is stable per pupil and only shuffled when the exam says so', () => {
  const plain = arrangePaper(paper, { id: 'e1' }, 'S1');
  assert.deepEqual(plain.map((q) => q.qid), ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7']);
  const exam = { id: 'e1', shuffleQuestions: true, shuffleOptions: true };
  const a = arrangePaper(paper, exam, 'S1');
  assert.deepEqual(arrangePaper(paper, exam, 'S1'), a, 'same pupil, same order after a reload');
  assert.deepEqual(a.map((q) => q.qid).sort(), ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7']);
  const others = ['S2', 'S3', 'S4', 'S5'].map((s) => arrangePaper(paper, exam, s).map((q) => q.qid).join());
  assert.ok(others.some((o) => o !== a.map((q) => q.qid).join()), 'different pupils get different orders');
  assert.deepEqual(a.find((q) => q.qid === 'q2').options.map((o) => o.id), ['true', 'false'], 'true/false never shuffled');
  assert.deepEqual(a.find((q) => q.qid === 'q1').options.map((o) => o.id).sort(), ['a', 'b', 'c', 'd']);
});

test('answered checks, cleaning and progress counts', () => {
  const qs = paper.questions;
  const answers = { q1: 'a', q2: '', q3: ['', ' 5 '], q4: { l1: '' }, q5: '  ', q6: 'Because…', q7: [], stray: 'x' };
  assert.deepEqual(qs.map((q) => isAnswered(q, answers[q.qid])), [true, false, true, false, false, true, false]);
  assert.deepEqual(cleanAnswers(qs, answers), { q1: 'a', q3: ['', ' 5 '], q6: 'Because…' });
  assert.equal(cleanAnswers(qs, { q6: 'x'.repeat(6000) }).q6.length, 5000);
  assert.deepEqual(cleanAnswers(qs, { q4: { l1: 'r2', l2: undefined, l3: '' } }), { q4: { l1: 'r2' } }, 'no undefined values reach Firestore');
  assert.deepEqual(progress(qs, answers, ['q2', 'q6', 'gone']), { total: 7, answered: 3, unanswered: 4, flagged: 2 });
});

test('recovery: unsaved device changes win over an older server copy, never over a newer one', () => {
  const server = { answers: { q1: 'a' }, flagged: [], saveCount: 4 };
  assert.equal(recover(server, null).source, 'server');
  const unsaved = { answers: { q1: 'b', q2: 'true' }, flagged: ['q2'], baseSaveCount: 4, dirty: true, current: 2 };
  assert.deepEqual(recover(server, unsaved), { answers: unsaved.answers, flagged: ['q2'], current: 2, dirty: true, source: 'device' });
  assert.equal(recover({ ...server, saveCount: 6 }, unsaved).source, 'server', 'another device saved later');
  assert.equal(recover(server, { ...unsaved, dirty: false }).source, 'server');
  assert.equal(recover(server, { ...unsaved, dirty: false }).current, 2, 'still resumes at the last question');
});

test('reference code is short, stable and differs between attempts', () => {
  assert.equal(referenceCode('demo-live_BS-2026-0007'), referenceCode('demo-live_BS-2026-0007'));
  assert.match(referenceCode('demo-live_BS-2026-0007'), /^[0-9A-Z]{7}$/);
  assert.notEqual(referenceCode('demo-live_BS-2026-0007'), referenceCode('demo-live_BS-2026-0008'));
});
