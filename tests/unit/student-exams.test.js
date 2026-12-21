import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyExams, isAssigned, subjectPerformance, overallSummary } from '../../public/js/core/student-exams.js';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 21, 10);
const exam = (id, startOffset, endOffset, over = {}) => ({ id, status: 'scheduled', studentIds: null, startsAt: new Date(NOW + startOffset), endsAt: new Date(NOW + endOffset), ...over });

test('isAssigned: whole class or a chosen group', () => {
  assert.equal(isAssigned({ studentIds: null }, 'A'), true);
  assert.equal(isAssigned({ studentIds: ['A', 'B'] }, 'A'), true);
  assert.equal(isAssigned({ studentIds: ['B'] }, 'A'), false);
});

test('classifyExams sorts exams into available, upcoming and history', () => {
  const exams = [
    exam('open', -H, 2 * H),
    exam('open-soon-closing', -H, H),
    exam('started', -H, 2 * H),
    exam('done', -H, 2 * H),
    exam('future', 24 * H, 26 * H),
    exam('ended-missed', -5 * H, -4 * H),
    exam('ended-unsubmitted', -5 * H, -4 * H),
    exam('closed', -50 * H, -49 * H, { status: 'closed' }),
    exam('archived', -90 * H, -89 * H, { status: 'archived' }),
  ];
  const attempts = [
    { examId: 'started', status: 'in_progress' },
    { examId: 'done', status: 'submitted' },
    { examId: 'ended-unsubmitted', status: 'in_progress' },
    { examId: 'closed', status: 'timed_out' },
    { examId: 'archived', status: 'submitted' },
  ];
  const results = [{ examId: 'archived', percentage: 80 }];
  const { available, upcoming, history } = classifyExams(exams, attempts, results, NOW);
  assert.deepEqual(available.map((e) => [e.id, e.state]), [['open-soon-closing', 'not_started'], ['open', 'not_started'], ['started', 'in_progress']]);
  assert.deepEqual(upcoming.map((e) => e.id), ['future']);
  assert.deepEqual(history.map((e) => [e.id, e.state]), [
    ['done', 'submitted'], ['ended-missed', 'missed'], ['ended-unsubmitted', 'timed_out'], ['closed', 'timed_out'], ['archived', 'submitted'],
  ]);
  assert.equal(history.at(-1).result.percentage, 80);
});

test('subject performance and overall summary from published results', () => {
  const results = [
    { subjectId: 'math', percentage: 80, absent: false, markedAt: new Date(NOW - 2 * H), grade: 'A' },
    { subjectId: 'math', percentage: 60, absent: false, markedAt: new Date(NOW - H), grade: 'B' },
    { subjectId: 'eng', percentage: 50, absent: false, markedAt: new Date(NOW - H) },
    { subjectId: 'eng', percentage: 0, absent: true, markedAt: new Date(NOW) },
  ];
  const perf = subjectPerformance(results);
  const math = perf.find((p) => p.subjectId === 'math');
  assert.deepEqual([math.count, math.average, math.best, math.lowest, math.latest.grade], [2, 70, 80, 60, 'B']);
  const eng = perf.find((p) => p.subjectId === 'eng');
  assert.deepEqual([eng.count, eng.absent, eng.average], [2, 1, 25]);
  const all = overallSummary(results);
  assert.deepEqual([all.count, all.average, all.best.subjectId, all.weakest.subjectId], [4, 47.5, 'math', 'eng']);
  assert.deepEqual(overallSummary([]), { count: 0, average: null, best: null, weakest: null, subjects: [] });
});
