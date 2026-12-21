// Fails (exit 1) if any file that Git would commit looks like it contains a private credential.
// Firebase web config values (apiKey "AIza…", projectId, appId) are public and allowed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const FORBIDDEN_FILES = [/^\.env(\..*)?$/, /^\.firebaserc$/, /firebase-adminsdk.*\.json$/i, /^service-?account.*\.json$/i, /\.(pem|key|p12)$/i];
const PATTERNS = [
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['service account JSON', /"type"\s*:\s*"service_account"/],
  ['service account private_key field', /"private_key"\s*:/],
  ['Google OAuth refresh/CI token', /\b1\/\/0[A-Za-z0-9_-]{20,}/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ['Netlify personal access token', /\bnfp_[A-Za-z0-9]{30,}\b/],
];
const SELF = 'scripts/check-secrets.mjs';

// Tracked files plus untracked files that are not ignored = everything that could be committed.
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
  .split('\n').filter(Boolean).filter((f) => f !== SELF && f !== 'package-lock.json');

const problems = [];
for (const f of files) {
  if (FORBIDDEN_FILES.some((re) => re.test(basename(f)))) problems.push(`${f}: file type must never be committed`);
  let text;
  try { text = readFileSync(f, 'utf8'); } catch { continue; }
  for (const [label, re] of PATTERNS) if (re.test(text)) problems.push(`${f}: looks like a ${label}`);
}

if (problems.length) {
  console.error('Possible secrets found:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`No secrets found in ${files.length} committable files.`);
