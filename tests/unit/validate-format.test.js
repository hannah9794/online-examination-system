import { test } from 'node:test';
import assert from 'node:assert/strict';
import { required, email, minLength, maxLength, password, matches, numberRange, phone, check, validateAll, normaliseText } from '../../public/js/core/validate.js';
import { formatDate, formatDateTime, formatDuration, formatPercent, plural, initials } from '../../public/js/core/format.js';

test('required rejects empty, whitespace and empty lists', () => {
  const r = required('Name');
  assert.equal(r(''), 'Name is required.');
  assert.equal(r('   '), 'Name is required.');
  assert.equal(r(null), 'Name is required.');
  assert.equal(r([]), 'Name is required.');
  assert.equal(r('Ama'), null);
  assert.equal(r(0), null);
});

test('email accepts normal addresses and the internal student username domain', () => {
  const e = email();
  assert.equal(e('teacher@school.test'), null);
  assert.equal(e('bs-2026-0001@students.bsems.invalid'), null);
  assert.match(e('not-an-email'), /valid email/);
  assert.match(e('a@b'), /valid email/);
  assert.equal(e(''), null, 'empty is left to required()');
});

test('password policy: 8+ characters with a letter and a number', () => {
  const p = password();
  assert.match(p('short1'), /at least 8/);
  assert.match(p('allletters'), /letter and one number/);
  assert.match(p('12345678'), /letter and one number/);
  assert.equal(p('Fictional1'), null);
});

test('length, match, range and phone validators', () => {
  assert.match(minLength(3, 'Class name')('ab'), /at least 3/);
  assert.equal(minLength(3)('abc'), null);
  assert.match(maxLength(5)('abcdef'), /5 characters or fewer/);
  let other = 'Secret12';
  assert.equal(matches(() => other)('Secret12'), null);
  other = 'Different1';
  assert.ok(matches(() => other)('Secret12'));
  assert.equal(numberRange(1, 9, 'Level')('9'), null);
  assert.match(numberRange(1, 9, 'Level')('10'), /between 1 and 9/);
  assert.match(numberRange(1, 9, 'Level')('x'), /number/);
  assert.equal(phone()('024 000 0000'), null);
  assert.ok(phone()('abc'));
});

test('check returns the first error; validateAll maps fields', () => {
  assert.equal(check('', [required('Email'), email()]), 'Email is required.');
  assert.deepEqual(validateAll({ name: '', email: 'x' }, { name: [required('Name')], email: [email()] }), {
    name: 'Name is required.', email: 'Enter a valid email address, like name@example.com.',
  });
  assert.equal(normaliseText('  Ama   Boateng \n'), 'Ama Boateng');
});

test('dates and times are shown in Ghana time (GMT)', () => {
  const d = new Date(Date.UTC(2026, 11, 21, 9, 5));
  assert.equal(formatDate(d), '21 Dec 2026');
  assert.equal(formatDateTime(d), '21 Dec 2026, 09:05');
  assert.equal(formatDate({ toDate: () => d }), '21 Dec 2026', 'accepts Firestore Timestamps');
  assert.equal(formatDate(null), '—');
});

test('countdowns, percentages, plurals and initials', () => {
  assert.equal(formatDuration(65_000), '1:05');
  assert.equal(formatDuration(3_725_000), '1:02:05');
  assert.equal(formatDuration(-10), '0:00');
  assert.equal(formatPercent(87.456, 1), '87.5%');
  assert.equal(plural(1, 'student'), '1 student');
  assert.equal(plural(3, 'class', 'classes'), '3 classes');
  assert.equal(initials('Adwoa Demo-Admin'), 'AD');
  assert.equal(initials('Kofi'), 'K');
  assert.equal(initials(''), '?');
});
