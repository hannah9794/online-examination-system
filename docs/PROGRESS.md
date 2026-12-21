# BSEMS — Progress Log

This log separates what is **completed and verified**, what is **pending**, and **known issues** for each phase. A test is listed as passing only if it was actually run.

| Phase | Status |
|---|---|
| 1. Architecture and planning | Completed — plan approved by the project owner (decisions D1–D16 accepted with recommended defaults) |
| 2. Project structure and Firebase configuration | Completed — awaiting owner review |
| 3. Database architecture and security rules | Not started |
| 4. Shared design system | Not started |
| 5. Authentication | Not started |
| 6. Administrator portal | Not started |
| 7. Teacher portal | Not started |
| 8. Student portal | Not started |
| 9. Examination engine | Not started |
| 10. Marking and results | Not started |
| 11. Integration and quality assurance | Not started |
| 12. Netlify deployment | Not started |
| 13. Live testing | Not started |
| 14. Academic technical documentation | Not started |

---

## Phase 2 — Project structure and Firebase configuration

### Completed

- **Folder structure** as defined in `PROJECT_PLAN.md` §4. Two additions:
  - `public/js/pages/` for standalone page scripts
  - `tests/helpers/` for shared test code
- **Firebase initialisation** (`public/js/core/firebase.js`):
  - one place that sets up Auth and Firestore
  - persistent offline cache shared across tabs
  - always uses the local emulators when running on `localhost`/`127.0.0.1`
- **Firebase SDK pinned** to version 13.5.1 and loaded from Google's CDN (decision D10) through the wrapper modules in `public/js/core/sdk/`.
- **Placeholder public config** (`public/js/config/firebase-config.js`). When the real values are missing, the site explains that Firebase isn't configured; it doesn't crash.
- **Placeholder Security Rules** that deny every read and write until Phase 3. No index definitions yet.
- **Netlify configuration** (`netlify.toml`, `public/_headers`, `public/_redirects`):
  - publish `public`, no build command
  - strict CSP with no inline script or style, `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `COOP`
- **Local dev server** (`scripts/dev-server.mjs`):
  - applies the same `_headers` as Netlify
  - CSP widened only to reach the local emulators
  - path-traversal protection; `_headers`/`_redirects` are not served
- **Secret scanner** (`scripts/check-secrets.mjs`) and a `.gitignore` covering credentials, `.firebaserc`, logs and emulator data.
- **Temporary home page** reporting the Firestore connection state, plus a 404 page.
- **README** with setup, testing and Firebase connection steps.

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Unit (headers, config) | `npm run test:unit` | **10 / 10 passed** |
| End-to-end (Chromium + Auth/Firestore emulators) | `npm run test:e2e` | **5 / 5 passed** |
| Secret scan | `npm run check:secrets` | **Passed** — no secrets in committable files |

The end-to-end tests check that:
1. the security headers are present;
2. the page reaches the Firestore emulator, and the placeholder rules deny the read;
3. the Auth emulator accepts a sign-up made with the app's own configuration;
4. unknown paths return a 404;
5. `_headers` is not served.

In this environment the Firebase SDK is served to the browser from `node_modules/firebase` (byte-identical CDN files), because the sandbox cannot reach `www.gstatic.com`.

### Pending (needs the project owner)

- Real Firebase project on the Spark plan and its public web config (see README, "Connecting a real Firebase project"). Until then the site works only locally against the emulators.

### Known issues / notes

- `npm audit` reports 7 moderate advisories, all in transitive dependencies of `firebase-tools` (`glob`, `minimatch`). These are development-only tools and are never shipped to the website. The suggested `npm audit fix --force` would downgrade firebase-tools, so they're left until upstream fixes them.
- firebase-tools 16 requires **Java 25+**. Java 25 was installed in the development environment, and the README states the requirement.
