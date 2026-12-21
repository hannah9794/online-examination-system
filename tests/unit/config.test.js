import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('emulator project id uses the demo- prefix so a real project is never touched', () => {
  assert.match(read('public/js/config/firebase-config.js'), /EMULATOR_PROJECT_ID = 'demo-[a-z0-9-]+'/);
  assert.match(read('package.json'), /--project demo-bsems/);
});

test('all SDK wrapper modules pin the same Firebase version as package.json', () => {
  const version = JSON.parse(read('package.json')).devDependencies.firebase;
  for (const f of readdirSync(new URL('../../public/js/core/sdk/', import.meta.url))) {
    const m = read(`public/js/core/sdk/${f}`).match(/firebasejs\/([\d.]+)\//);
    assert.equal(m?.[1], version, f);
  }
});

test('placeholder security rules deny everything until Phase 3', () => {
  assert.match(read('firestore.rules'), /allow read, write: if false;/);
});

test('netlify publishes public/ with no build step', () => {
  const toml = read('netlify.toml');
  assert.match(toml, /publish = "public"/);
  assert.match(toml, /command = ""/);
});

test('.gitignore excludes credentials and local Firebase bindings', () => {
  const gi = read('.gitignore');
  for (const entry of ['.env', '.firebaserc', 'node_modules/', 'service-account*.json']) assert.ok(gi.includes(entry), entry);
});
