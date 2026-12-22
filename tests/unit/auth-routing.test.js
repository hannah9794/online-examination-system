// Sign-in routing rules: username mapping, role/status routing and open-redirect protection.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  usernameToEmail, isUsernameAccount, routeFor, sanitiseNext, destinationAfterLogin,
} from '../../public/js/core/auth-routing.js';

const ORIGIN = 'https://bsems.example';
const active = (role, extra = {}) => ({ role, status: 'active', ...extra });

test('usernames map to the reserved internal domain; emails pass through', () => {
  assert.equal(usernameToEmail(' BS-2026-0001 '), 'bs-2026-0001@students.bsems.invalid');
  assert.equal(usernameToEmail('K.Mensah@Demo.bsems.test'), 'k.mensah@demo.bsems.test');
  assert.equal(isUsernameAccount('bs-2026-0001@students.bsems.invalid'), true);
  assert.equal(isUsernameAccount('teacher@school.test'), false);
});

test('routeFor sends each role to its own portal and everyone else to the status page', () => {
  assert.equal(routeFor(active('admin')), '/admin/');
  assert.equal(routeFor(active('teacher')), '/teacher/');
  assert.equal(routeFor(active('student')), '/student/');
  assert.equal(routeFor(active('student', { mustChangePassword: true })), '/change-password.html');
  for (const status of ['pending', 'suspended', 'rejected', 'disabled']) {
    assert.equal(routeFor({ role: 'teacher', status }), '/pending.html', status);
  }
  assert.equal(routeFor(null), '/pending.html');
  assert.equal(routeFor({ role: null, status: 'active' }), '/pending.html');
  assert.equal(routeFor({ role: 'superuser', status: 'active' }), '/pending.html');
});

test('sanitiseNext accepts only same-origin paths', () => {
  assert.equal(sanitiseNext('/teacher/#/exams/manage', ORIGIN), '/teacher/#/exams/manage');
  assert.equal(sanitiseNext('/admin/?x=1#/users', ORIGIN), '/admin/?x=1#/users');
  for (const bad of ['//evil.example/', '/\\evil.example', 'https://evil.example/', 'javascript:alert(1)', 'admin/', '', null, undefined, 42]) {
    assert.equal(sanitiseNext(bad, ORIGIN), null, String(bad));
  }
});

test('destinationAfterLogin honours ?next only inside the user’s own portal', () => {
  assert.equal(destinationAfterLogin(active('admin'), '/admin/#/users/approvals', ORIGIN), '/admin/#/users/approvals');
  assert.equal(destinationAfterLogin(active('teacher'), '/admin/#/users', ORIGIN), '/teacher/');
  assert.equal(destinationAfterLogin(active('student'), '//evil.example/student/', ORIGIN), '/student/');
  assert.equal(destinationAfterLogin({ role: 'teacher', status: 'suspended' }, '/teacher/', ORIGIN), '/pending.html');
  assert.equal(destinationAfterLogin(active('student', { mustChangePassword: true }), '/student/#/results', ORIGIN), '/change-password.html');
});
