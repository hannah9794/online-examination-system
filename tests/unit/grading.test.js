import { test } from 'node:test';
import assert from 'node:assert/strict';
import { percentage, gradeFor, validateBands, summarise, distribution, rescore } from '../../public/js/core/grading.js';
import { DEFAULT_GRADING_SCHEMES } from '../../public/js/config/grading-defaults.js';
import { toAccraInput, fromAccraInput } from '../../public/js/core/format.js';

const [primary, jhs] = DEFAULT_GRADING_SCHEMES;

test('percentages round to one decimal place', () => {
  assert.equal(percentage(7, 10), 70);
  assert.equal(percentage(2, 3), 66.7);
  assert.equal(percentage(5, 0), 0);
});

test('grades come from the band containing the percentage, edges included', () => {
  assert.deepEqual(gradeFor(80, primary), { grade: 'A', remark: 'Advanced' });
  assert.deepEqual(gradeFor(79.99, primary), { grade: 'P', remark: 'Proficient' });
  assert.deepEqual(gradeFor(0, primary), { grade: 'B', remark: 'Beginning' });
  assert.deepEqual(gradeFor(100, jhs), { grade: '1', remark: 'Highest' });
  assert.deepEqual(gradeFor(34.99, jhs), { grade: '9', remark: 'Lowest' });
  assert.deepEqual(gradeFor(50, null), { grade: null, remark: null });
});

test('the default schemes are valid; broken schemes are explained', () => {
  for (const s of DEFAULT_GRADING_SCHEMES) assert.equal(validateBands(s.bands), null, s.id);
  assert.match(validateBands([]), /at least one/);
  assert.match(validateBands([{ grade: 'A', min: 0, max: 60 }, { grade: 'B', min: 50, max: 100 }]), /overlap/);
  assert.match(validateBands([{ grade: 'A', min: 0, max: 40 }, { grade: 'B', min: 50, max: 100 }]), /gap/);
  assert.match(validateBands([{ grade: 'A', min: 10, max: 100 }]), /start at 0/);
  assert.match(validateBands([{ grade: 'A', min: 0, max: 90 }]), /end at 100/);
  assert.match(validateBands([{ grade: '', min: 0, max: 100 }]), /needs a grade/);
  assert.match(validateBands([{ grade: 'A', min: 60, max: 40 }]), /above the highest/);
  assert.equal(validateBands([{ grade: 'F', min: 0, max: 49.99 }, { grade: 'P', min: 50, max: 100 }]), null);
});

test('summary statistics and distribution', () => {
  const s = summarise([40, 55, 70, 85]);
  assert.deepEqual(s, { count: 4, mean: 62.5, median: 62.5, highest: 85, lowest: 40, passed: 3, passRate: 75 });
  assert.equal(summarise([]).mean, null);
  assert.equal(summarise([30, 60, 90]).median, 60);
  const d = distribution([0, 9.9, 10, 95, 100]);
  assert.equal(d[0].count, 2);
  assert.equal(d[1].count, 1);
  assert.equal(d[9].count, 2);
  assert.equal(d[9].label, '90–100');
});

test('rescore recomputes total, percentage and grade', () => {
  assert.deepEqual(rescore({ autoScore: 5, manualScore: 2.5, maxScore: 10 }, primary), { totalScore: 7.5, percentage: 75, grade: 'P', remark: 'Proficient' });
});

test('schedule inputs are read and written in Ghana time (UTC+0)', () => {
  const d = fromAccraInput('2026-12-21T09:30');
  assert.equal(d.toISOString(), '2026-12-21T09:30:00.000Z');
  assert.equal(toAccraInput(d), '2026-12-21T09:30');
  assert.equal(fromAccraInput('21/12/2026'), null);
  assert.equal(toAccraInput(null), '');
});
