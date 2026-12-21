import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { indexes, fieldOverrides } = JSON.parse(readFileSync(new URL('../../firestore.indexes.json', import.meta.url), 'utf8'));
const COLLECTIONS = new Set(['users', 'students', 'classes', 'subjects', 'academicYears', 'terms', 'enrolments', 'teachingAssignments',
  'questions', 'media', 'exams', 'examPapers', 'answerKeys', 'attempts', 'results', 'gradingSchemes', 'notifications', 'auditLogs', 'settings']);

test('composite indexes are well-formed and refer to real collections', () => {
  const seen = new Set();
  for (const ix of indexes) {
    assert.ok(COLLECTIONS.has(ix.collectionGroup), ix.collectionGroup);
    assert.equal(ix.queryScope, 'COLLECTION');
    assert.ok(ix.fields.length >= 2, 'a composite index needs at least two fields');
    for (const f of ix.fields) assert.ok(['ASCENDING', 'DESCENDING'].includes(f.order));
    const key = ix.collectionGroup + ':' + ix.fields.map((f) => f.fieldPath + f.order).join(',');
    assert.ok(!seen.has(key), `duplicate index ${key}`);
    seen.add(key);
  }
});

test('bulky fields have their automatic indexes disabled', () => {
  const off = new Set(fieldOverrides.filter((o) => o.indexes.length === 0).map((o) => `${o.collectionGroup}.${o.fieldPath}`));
  for (const f of ['attempts.answers', 'examPapers.questions', 'answerKeys.keys', 'media.dataUrl', 'results.perQuestion']) {
    assert.ok(off.has(f), f);
  }
});
