# BSEMS — Progress Log

This log separates what is **completed and verified**, what is **pending**, and **known issues** for each phase. A test is listed as passing only if it was actually run.

| Phase | Status |
|---|---|
| 1. Architecture and planning | Completed — plan approved by the project owner (decisions D1–D16 accepted with recommended defaults) |
| 2. Project structure and Firebase configuration | Completed — approved by the project owner |
| 3. Database architecture and security rules | Completed in the emulator — approved by the project owner; deployment to the real project pending |
| 4. Shared design system | Completed — approved by the project owner |
| 5. Authentication | Completed in the emulator — awaiting owner review |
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

---

## Phase 3 — Database architecture and security rules

### Completed

- **`firestore.rules`:** full role-based rules for all 19 collections. They cover:
  - account approval and suspension, and blocking self-assigned roles
  - teacher scope by assigned class and subject
  - the exam, results and publication workflows
  - exam timing by server time (window, duration, 60 s grace)
  - one attempt per student, frozen after submission
  - answer-key protection
  - audited admin actions (`getAfter`), an append-only audit log
  - public school details for the login page
  - field-level validation on every write
- **`firestore.indexes.json`:** 18 composite indexes, and automatic indexing switched off for 7 bulky fields.
- **`docs/DATA_MODEL.md`:** the as-built data model, the workflows, the changes from the plan and their reasons, and residual risks.
- **`scripts/seed-emulator.mjs` (`npm run seed`):** a fictional demonstration school for the **local emulators only**. It refuses non-`demo-` projects.

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Security Rules (Firestore emulator) | `npm run test:rules` | **78 / 78 passed** |
| Unit (headers, config, rules hygiene, indexes) | `npm run test:unit` | **12 / 12 passed** |
| End-to-end (Chromium + Auth/Firestore emulators + seed data) | `npm run test:e2e` | **9 / 9 passed** |
| Secret scan | `npm run check:secrets` | **Passed** |

**Rules tests by area:**
- users and approval: 19
- academics: 8
- question bank and images: 7
- exams: 13
- attempts and timing: 13
- results: 10
- audit, settings and notifications: 8

**Plan risks with explicit tests:** S1 (self-promotion), S2 (answer keys), S3 (student records), S4 (score tampering), S5 (deadline), S6 (duplicate attempt and resubmission), S7 (early access), S10 (suspension), S11 (scraping through list queries), S12 (audit forgery).

**Mutation check.** To confirm the deny tests really detect weaknesses, three rules were deliberately weakened in turn:
- the role-on-registration check;
- the attempt deadline check;
- the result `published` check.

Each was caught by the intended test (S1, S5 and published-results respectively). The rules were then restored, and the full suite passes.

**End-to-end with seed data.** Real emulated sign-ins from the browser confirmed that:
- a seeded student can start the open test, read a paper containing no answers, is refused the answer key, can submit, and is refused a resubmission;
- a teacher sees only their own class's students;
- a pending account reads only its own profile;
- the admin sees pending approvals and student counts.

### Pending (needs the project owner)

- Create the real Firebase project and send its public web config (listed under Phase 2).
- Deploy `firestore.rules` and `firestore.indexes.json` to the real project, using the README instructions. Not possible from this environment without your Firebase login.

### Known issues / notes

- Residual risks the rules cannot cover are listed in `docs/DATA_MODEL.md` §5. For example, the exam builder must strip answers from the paper; this will be unit-tested in Phase 7.
- The grading bands in the seed data are **fictional examples** (decision D6). Replace them with the school's official bands through the admin portal (Phase 6).
- The temporary home page now reads the public `settings/school` document to confirm the connection, instead of relying on a refused read.

---

## Phase 4 — Shared design system

### Completed

- **CSS:**
  - `tokens.css`: colours, type, spacing, layout, plus the student-portal sizing
  - `base.css`, `layout.css`: app shell, sidebar, top bar, responsive drawer and rail, page structure, public pages
  - `components.css`, `utilities.css`, `print.css`
- **Fonts and icons:**
  - Inter self-hosted (OFL licence included), covering Ghanaian-language letters
  - 57 original SVG icons in one sprite
- **JavaScript:**
  - `core/dom.js`: safe `h()` builder that refuses `innerHTML`
  - `core/validate.js`, `core/format.js`
  - components: app shell, form fields and `createForm`, data table, toolbar, pagination, dialog and confirm, toast, states and badges, stat card
- **Pages:**
  - hidden `/styleguide.html`, showing every component with fictional data
  - home and 404 pages restyled with the design system
- **Documentation:** `docs/DESIGN_SYSTEM.md`.

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Unit (incl. 32 colour-contrast checks, validators, formatters) | `npm run test:unit` | **51 / 51 passed** |
| End-to-end (Chromium) | `npm run test:e2e` | **28 / 28 passed** (19 new for Phase 4) |
| Security Rules | `npm run test:rules` | **78 / 78 passed** (unchanged) |
| Secret scan | `npm run check:secrets` | **Passed** |

**What the Phase 4 end-to-end tests cover:**
- layouts at 360, 768 and 1280 px, with no horizontal overflow and the correct navigation mode;
- keyboard-only use of the skip link, navigation groups, sidebar collapse (remembered), mobile drawer (focus moves in, page inert, Escape restores focus), table sorting, search, filters and pagination, form validation (error summary, focus on first invalid field, `aria-describedby`), dialogs (Cancel focused for destructive actions, Escape, focus return), toasts and the user menu;
- student sizing (44 px targets, 17 px text);
- axe-core in 8 states, with no serious or critical violations;
- no console errors or CSP violations.

**Real bug found and fixed by the tests:** sorting a table rebuilt its header and lost keyboard focus, so a second key press did nothing. Focus now stays on the sort button.

**axe sanity check:** an unlabelled input and a nameless button were injected deliberately, and axe reported both. This confirms the "no violations" results are meaningful.

### Pending

- SVG charts are deferred to Phase 6, where the dashboards use them. The plan listed them as a shared component.
- Manual screen-reader testing (NVDA/VoiceOver) and real-device checks are scheduled for Phase 11. Firefox/WebKit runs are also scheduled for Phase 11, if those browsers can be installed in the test environment.

### Known issues / notes

- Two token values were darkened after the contrast check: the input border (2.47:1 → over 3:1, WCAG 1.4.11) and the disabled text (4.09:1 → over 4.5:1).

---

## Phase 5 — Authentication

### Completed

- **Sign-in page** (`/`):
  - accepts a school username (for example `BS-2026-0001`) or an email address;
  - shows the school name from the public `settings/school` document;
  - gives the same generic message for a wrong password and an unknown account;
  - by default the session lasts until the browser closes. "Keep me signed in" is opt-in, with advice against using it on shared computers.
- **Role-based redirection:** an active admin goes to `/admin/`, a teacher to `/teacher/` and a student to `/student/`. A `mustChangePassword` account goes to `/change-password.html`. Any other status goes to `/pending.html`.
- **Safe `?next=` return:** only same-origin paths inside the user's own portal are accepted, so the page cannot be used as an open redirect.
- **Portal guards** (`core/session.js`, `requireUser`):
  - signed-out visitors go to sign-in and come back afterwards;
  - wrong roles go to their own portal;
  - the profile is watched live, so suspension, rejection or approval takes effect immediately;
  - decisions use only server-confirmed data, never an unconfirmed local write.
- **Account request** (`register.html`):
  - creates a pending, role-less profile and sends a verification email, then shows a confirmation screen;
  - if requests are closed, the rules refuse the profile and the new login is deleted again.
- **Account status** (`pending.html`):
  - separate messages for pending, suspended, declined, disabled and missing profiles, with the reason;
  - resend verification and "I have verified it";
  - moves on by itself when the account is approved.
- **Forgot password** (`forgot-password.html`): the same reply whether or not the account exists. Pupil usernames are told to ask their teacher, and no email is sent.
- **Email action handler** (`auth-action.html`):
  - handles password reset, email verification and email recovery;
  - removes the one-time code from the address bar;
  - shows clear messages for invalid or expired links.
- **Password changes:**
  - forced change for temporary passwords (`change-password.html`);
  - Settings › Password in every portal;
  - both re-check the current password and refuse to reuse it.
- **Secure sign-out:**
  - waits for queued writes and signs out;
  - clears session storage and the local Firestore cache;
  - replaces history, so Back does not show a protected page.
- **Automatic sign-out** after 30 minutes without activity in any BSEMS tab. It pauses during an exam (hook ready for Phase 9).
- **Account approvals** (admin, Users › Account approvals):
  - approve with a role (teacher, student or administrator); a pupil's request must be linked to a student record, whose `authUid` is set in the same batch;
  - or decline with a reason;
  - every decision is audited.
- **Suspension and reactivation** service (`setUserStatus`, audited). The rules refuse an admin changing their own status. The suspend/reactivate buttons are added with Users › Teachers/Students in Phase 6.
- **First-run setup wizard:** shown to an admin while `settings/system` is missing. It creates the school details, system defaults (`bootstrapLocked: true`) and the fictional example grading schemes in one audited batch, and never overwrites an existing scheme.
- **Portal shells** for all three roles: full navigation, a hash router (focus moves to the page heading), and clearly labelled placeholders that name the phase building each section.
- **Code organisation:**
  - `core/audit.js`, `core/router.js`, `core/auth-routing.js` (pure rules, unit-tested);
  - `services/users.js`, `services/settings.js`;
  - `config/grading-defaults.js` (shared with the seed script).

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **55 / 55 passed** (4 new: username mapping, routing, open-redirect protection) |
| Security Rules | `npm run test:rules` | **78 / 78 passed** (unchanged) |
| End-to-end (Chromium, Auth + Firestore emulators) | `npm run test:e2e` | **51 / 51 passed** (23 new for Phase 5; Phase 2 home-page test updated for the sign-in page) |
| Secret scan | `npm run check:secrets` | **Passed** |

**What the Phase 5 end-to-end tests cover** (real browser, real rules):
- **Sign-in and routing:**
  - generic error for a wrong password and for an unknown account;
  - each role lands in its own portal, and a pupil signs in with a username;
  - guards and `?next` return work; `//evil.example`, `https://evil.example/…` and `/\evil.example` are ignored.
- **Requests and approval:**
  - register → verification email (emulator link) → pending page → admin approves in the UI → the user's open page moves to the teacher portal, with an audit entry;
  - a pupil's request linked to a student record;
  - a declined request shows its reason.
- **Rules on roles and status:**
  - creating your own profile as admin or active, promoting yourself, activating yourself, creating someone else's profile, and a forged audit batch are all refused;
  - pending users cannot read school data;
  - an admin cannot suspend themselves.
- **Suspension:**
  - an open portal is locked immediately, and the rules deny data;
  - a fresh sign-in ends on the status page;
  - reactivation restores access live.
- **Passwords:**
  - forgot → reset link → new password works, the old one fails, and the link cannot be reused;
  - unknown emails get the same reply, and usernames get no email;
  - forced change for a temporary password;
  - Settings › Password.
- **Sign-out:** session cleared, and Back does not reopen the portal.
- **First-run setup:** validation, audited batch, `bootstrapLocked`, an existing scheme kept, and the wizard not shown again; a teacher calling the setup service is refused.
- **Requests closed:** refused, and no login is left behind.
- **Email links:** invalid links get a clear error.
- **axe-core:** sign-in, register, forgot password, account status, admin approvals and the student password page on mobile, with no serious or critical violations.

**Real bugs found and fixed by the tests:**
- Sign-out lost its "You have signed out" notice, because a second listener redirected first.
- The guard reacted to an optimistic local write before the server rejected it.
- The forced password change triggered two redirects at once.
- The approve dialog rendered the student list as text.

### Pending

- Owner actions that need your Firebase console:
  - promote your own account to administrator (PROJECT_PLAN §6.3);
  - set the custom email action URL to `https://<site>.netlify.app/auth-action.html` (Phase 12).
- Admin creation of pupil username logins, and "re-provision login" for forgotten pupil passwords, are built with Users › Students in Phase 6.
- Everything except approvals, setup and password is still a placeholder in each portal (Phases 6–10).
- Maintenance mode (`settings/system.maintenanceMode`) is stored but not yet enforced. It is planned with System configuration in Phase 6.

### Known issues / notes

- A suspended user can still sign in to Firebase Authentication. Disabling the Auth account needs the Admin SDK, which is not available on Spark. They only ever see the status page, and the rules deny all data (documented limitation, PROJECT_PLAN §6.5).
- With the default session-only sign-in, opening a portal in a new browser tab asks the user to sign in again. This is intentional for shared school computers.
- The test runs reach only the emulators. Behaviour against the real Firebase project (email delivery, authorised domains) is verified in Phases 12–13.

