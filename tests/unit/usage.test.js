import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPARK_LIMITS, estimateExamUsage, consoleUsageUrl } from '../../public/js/core/usage.js';

test('the plan’s example (40 pupils, 30 questions) stays well inside the daily Spark allowance', () => {
  const e = estimateExamUsage({ pupils: 40, minutes: 30, questions: 30, autosaveSeconds: 15, monitors: 1 });
  assert.equal(e.writes, 40 * (1 + 120 + 30 + 1 + 1) + 10);
  assert.ok(e.writes < SPARK_LIMITS.writes * 0.4, `${e.writes} writes`);
  assert.ok(e.reads < SPARK_LIMITS.reads * 0.2, `${e.reads} reads`);
  assert.equal(e.fits, true);
  assert.equal(e.writesShare, Math.round((e.writes / 20_000) * 1000) / 10);
});

test('a longer autosave interval and fewer monitors use less; very large sittings are flagged', () => {
  const a = estimateExamUsage({ pupils: 40, minutes: 60, questions: 20, autosaveSeconds: 15 });
  const b = estimateExamUsage({ pupils: 40, minutes: 60, questions: 20, autosaveSeconds: 30, monitors: 0 });
  assert.ok(b.writes < a.writes && b.reads < a.reads);
  assert.equal(estimateExamUsage({ pupils: 300, minutes: 90, questions: 40 }).fits, false);
  assert.deepEqual(estimateExamUsage({ pupils: 0, minutes: 30, questions: 10 }).writes, 10);
});

test('console link only for a real project', () => {
  assert.equal(consoleUsageUrl('demo-bsems'), null);
  assert.equal(consoleUsageUrl('REPLACE_ME'), null);
  assert.equal(consoleUsageUrl('my-school'), 'https://console.firebase.google.com/project/my-school/firestore/usage');
});
