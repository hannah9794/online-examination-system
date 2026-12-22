// Before deploying: is the public Firebase web config filled in and plausible?
// Usage: npm run check:config
import { firebaseConfig } from '../public/js/config/firebase-config.js';
import { configProblems } from './lib/firebase-config-check.mjs';

const problems = configProblems(firebaseConfig);
if (problems.length) {
  console.error('public/js/config/firebase-config.js is not ready for deployment:');
  for (const p of problems) console.error(`  - ${p}`);
  console.error('Copy the values from Firebase console → Project settings → Your apps → SDK setup and configuration (see docs/DEPLOYMENT.md).');
  process.exit(1);
}
console.log(`Firebase config looks right for project "${firebaseConfig.projectId}".`);
