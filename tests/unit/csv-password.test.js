import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, toCsv, fileName } from '../../public/js/core/csv.js';
import { temporaryPassword } from '../../public/js/core/temp-password.js';
import { password } from '../../public/js/core/validate.js';

test('CSV cells are quoted and protected against formula injection', () => {
  assert.equal(csvCell('Ama'), 'Ama');
  assert.equal(csvCell('Mensah, Kojo'), '"Mensah, Kojo"');
  assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+233'), "'+233");
  assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(csvCell(-5), '-5', 'negative numbers stay numbers');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(72.5), '72.5');
});

test('toCsv writes a header row and CRLF lines', () => {
  const csv = toCsv([{ n: 'Ama', s: 80 }, { n: 'Kofi, Jr', s: 65 }], [{ label: 'Name', value: (r) => r.n }, { label: 'Score', value: (r) => r.s }]);
  assert.equal(csv, 'Name,Score\r\nAma,80\r\n"Kofi, Jr",65\r\n');
});

test('file names are sanitised', () => {
  assert.equal(fileName('Basic 6 A — Term 1 / results', 'csv'), 'basic-6-a-term-1-results.csv');
  assert.equal(fileName('../../etc', 'json'), '..-..-etc.json');
  assert.equal(fileName('', 'csv'), 'export.csv');
});

test('temporary passwords satisfy the password policy and vary', () => {
  const seen = new Set();
  for (let i = 0; i < 50; i++) {
    const p = temporaryPassword();
    assert.equal(password()(p), null, p);
    assert.match(p, /^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/);
    seen.add(p);
  }
  assert.ok(seen.size > 40);
});
