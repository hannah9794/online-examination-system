import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configProblems } from '../../scripts/lib/firebase-config-check.mjs';
import { firebaseConfig } from '../../public/js/config/firebase-config.js';

// Fictional values in the right shape (not a real project).
const good = { apiKey: `AIza${'x'.repeat(35)}`, authDomain: 'bsems-school-demo.firebaseapp.com', projectId: 'bsems-school-demo', appId: '1:123456789012:web:0a1b2c3d4e5f' };

test('a complete, well-formed config passes', () => {
  assert.deepEqual(configProblems(good), []);
});

test('the config committed in the repository is complete and well formed', () => {
  assert.deepEqual(configProblems(firebaseConfig), []);
});

test('placeholders are reported as not filled in', () => {
  const placeholder = { apiKey: 'REPLACE_ME', authDomain: 'REPLACE_ME.firebaseapp.com', projectId: 'REPLACE_ME', appId: 'REPLACE_ME' };
  assert.equal(configProblems(placeholder).length, 4);
});

test('wrong shapes are explained', () => {
  const p = configProblems({ ...good, apiKey: 'abc', projectId: 'demo-bsems', authDomain: 'other.firebaseapp.com', appId: '1:2:ios:3' });
  assert.equal(p.length, 4); // apiKey, demo- prefix, authDomain, appId
  assert.ok(p.some((x) => x.includes('reserved for the local emulators')));
});
