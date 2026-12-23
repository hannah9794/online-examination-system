# BSEMS — Progress Log

This log separates what is **completed and verified**, what is **pending**, and **known issues** for each phase. A test is listed as passing only if it was actually run.

| Phase | Status |
|---|---|
| 1. Architecture and planning | Completed — plan approved by the project owner (decisions D1–D16 accepted with recommended defaults) |
| 2. Project structure and Firebase configuration | Completed — approved by the project owner |
| 3. Database architecture and security rules | Completed in the emulator — approved by the project owner; deployment to the real project pending |
| 4. Shared design system | Completed — approved by the project owner |
| 5. Authentication | Completed in the emulator — approved by the project owner |
| 6. Administrator portal | Completed in the emulator — approved by the project owner |
| 7. Teacher portal | Completed in the emulator — approved by the project owner (its marking and results pages were added in Phase 10) |
| 8. Student portal | Completed in the emulator — approved by the project owner |
| 9. Examination engine | Completed in the emulator — approved by the project owner |
| 10. Marking and results | Completed in the emulator — approved by the project owner |
| 11. Integration and quality assurance | Completed in the emulator — approved by the project owner (see `docs/QA_REPORT.md`) |
| 12. Netlify deployment | In progress — live at https://bsems-demo.netlify.app; first administrator and live verification still to do (see `docs/DEPLOYMENT.md`) |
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
- ~~Admin creation of pupil username logins and "re-provision login"~~ — done in Phase 6 (Users › Students).
- ~~Maintenance mode~~ — Phase 6 adds the switch and a notice for teachers and pupils (see Phase 6).

### Known issues / notes

- A suspended user can still sign in to Firebase Authentication. Disabling the Auth account needs the Admin SDK, which is not available on Spark. They only ever see the status page, and the rules deny all data (documented limitation, PROJECT_PLAN §6.5).
- With the default session-only sign-in, opening a portal in a new browser tab asks the user to sign in again. This is intentional for shared school computers.
- The test runs reach only the emulators. Behaviour against the real Firebase project (email delivery, authorised domains) is verified in Phases 12–13.


## Phase 6 — Administrator portal

Every page of the administrator navigation now works against Firestore. Nothing is simulated.
Placeholders remain only in the teacher and student portals (Phases 7–8).

### Completed

**Users**
- **Students:** list with search, class and status filters and pagination; add a pupil (record plus current-year enrolment); edit; suspend, withdraw or reactivate (the login is suspended or restored too, audited).
- **Pupil logins:** "Create login" gives the pupil a username such as `BS-2026-0001` and a temporary password shown once (copy button), with a forced change at first sign-in. "Replace login" for a forgotten password disables the old login and issues `BS-2026-0001-R2`, audited.
- **Teachers:** list, add a teacher with a temporary password, edit, suspend and reactivate (audited).
- **Account approvals:** from Phase 5.

**Academics**
- Classes, subjects, academic years and terms: add, edit, and delete only when nothing refers to the record (a class with pupils cannot be deleted).
- Set the current academic year and term (audited change of `settings/system`).
- **Enrolments:** enrol pupils into a class for a year, move pupils between classes (the pupil record and login follow, audited), and complete or withdraw enrolments.
- **Teacher assignments:** assign a teacher to a class and subject, then activate, deactivate or remove the assignment. The teacher's `assignedClassIds`/`assignedSubjectIds` are recomputed and audited.

**Examinations**
- Five lists: Manage, Approvals, Schedule, Live monitoring and History, each with search, status and type filters and pagination.
- **Examination page:**
  - details and instructions;
  - a staff-only preview of the paper with the correct answers, accepted answers and marking guides;
  - actions that depend on the status: approve; approve and schedule (Ghana time, and the window must be at least as long as the exam); reschedule; unschedule; return to the teacher with a required note; close early; close; archive; delete a draft or returned exam together with its paper and answer key.
  - Every decision is audited, and the rules enforce the allowed status steps.
- **Live monitoring:**
  - a real-time list of the class with each pupil's status, questions answered, last save, time left and how often they left the page;
  - "Close attempt" appears only after a pupil's own deadline has passed. The answers saved so far are kept for marking. The rules refuse it any earlier.

**Results**
- **Result approvals and publication lists.**
- **Results page for one examination:**
  - average, highest/lowest and pass-rate figures;
  - approve, or return to the teacher with a note;
  - correct a mark (the reason is recorded in the audit log, and the total, percentage and grade are recalculated with the exam's grading scheme);
  - publish, optionally releasing the correct answers; release or hide answers later; unpublish;
  - CSV export.
- **Grading schemes:** add, edit and delete with a band editor. Bands must cover 0–100 with no gap or overlap. A scheme used by an examination cannot be deleted.

**Dashboard**
- Totals: active pupils, active teachers, examinations open now, and work waiting for the administrator. Counts use server-side aggregation, one cheap read each.
- Lists of pending decisions and open examinations, with links.
- **Performance overview:** average score by class for the current term, from approved and published results; absent pupils are excluded. It is a single-colour ranked bar chart with a 50% pass-mark line, a tooltip on hover and keyboard focus, and a "Show as table" view. The bar colour was checked with the data-visualisation palette validator for contrast on white.
- Recent activity from the audit log.

**Reports (D7: CSV and print)**
- **Student performance:** all results of one pupil.
- **Class performance:** each pupil's percentage per examination, average and position, by term.
- **Examination reports:** sat, absent, average, median, highest, lowest and pass rate for every examination with results.
- Each report has "Download CSV" (cells that could start a spreadsheet formula are made safe) and "Print". The printed page has a school heading and hides the navigation; use "Save as PDF" in the browser for a PDF.
- **Audit logs:** newest first, filtered by record type or by person, with real cursor pagination (Firestore `startAfter`), and the current page as CSV. Entries cannot be edited or deleted (rules).

**Announcements (new navigation item, decision D12)**
- Post to everyone, to all teachers or all pupils, or to one class, with an optional end date; delete.
- The rules decide who can read each announcement: a Basic 4 pupil cannot read a Basic 6 announcement.
- Showing announcements on teacher and pupil dashboards is part of Phases 7–8.
- **Note for the owner:** the approved navigation had no Announcements item for administrators. One top-level item was added because D12 gives administrators this function. Please confirm this is acceptable.

**Settings**
- **School information:** name, motto, address, district, region, phone and email (audited).
- **System configuration:** allow account requests (enforced by the rules: requests are refused when off), autosave interval (stored now and used by the examination page in Phase 9), and maintenance mode. Every change is audited.
- **Maintenance mode** shows a notice on every teacher and pupil page; administrators are not affected. It does not yet block examinations (Phase 9 will decide whether it should).
- **Data export and recovery (D8):**
  - "Download full export (JSON)" covers all 19 collections the administrator can read. Timestamps are kept, and the export is audited. A warning explains that the file contains personal data and answer keys.
  - "Restore" accepts only a BSEMS export file. Every record is checked against the same constraints as the Security Rules, and a summary of new, replaced and rejected records is shown before anything is written.
  - Only classes, subjects, academic years, terms, grading schemes and questions can be restored. Accounts, pupils, examinations, attempts and results are never overwritten.
  - Restored questions that no longer exist are added to the administrator's own bank (the rules make the creator the owner). The restore is audited.
- **Profile:** name and phone.
- **Password:** from Phase 5.

**Code added**
- core: `csv.js`, `temp-password.js` and `grading.js` (unit-tested); Ghana-time helpers in `format.js`.
- components: `list-view.js`, `form-dialog.js` and `bar-chart.js`.
- services: `reference.js`, `provision.js`, `academics.js`, `people.js`, `exams.js` and `admin-data.js`.
- views (`portals/admin/views/`): `academics`, `placement`, `people`, `exams`, `results`, `dashboard`, `reports`, `settings` and `announcements`.

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **65 / 65 passed** (10 new: CSV safety, temporary passwords, grade bands, statistics, rescoring) |
| Security Rules | `npm run test:rules` | **78 / 78 passed** (rules unchanged in Phase 6) |
| End-to-end (Chromium, Auth + Firestore emulators) | `npm run test:e2e` | **81 / 81 passed** (30 new for Phase 6) |
| Secret scan | `npm run check:secrets` | **Passed** (126 files) |

**What the Phase 6 end-to-end tests cover** (real browser, real rules, fictional data):
- **Users and Academics (15 tests):**
  - class, subject, year and term management, including duplicate and in-use protection;
  - enrolment and class moves;
  - teacher assignments updating the teacher's access;
  - adding pupils and teachers with logins, then signing in with the temporary password;
  - replacement logins, where the old password stops working;
  - suspension locking the pupil's login;
  - search, filters and pagination;
  - axe checks.
- **Examinations and Results (7 tests):**
  - approve and schedule, including refusing a window that is too short and checking the stored time is Ghana time;
  - unschedule;
  - return with a required note, then delete;
  - the rules refuse deleting a scheduled exam;
  - closing an expired attempt with its answers kept, then closing and archiving the exam;
  - mark correction: a total above the maximum is refused, and the audit entry is written;
  - approve, then publish with answers;
  - a pupil can read their own result only after publication, never another pupil's, and not after it is unpublished;
  - CSV contents;
  - grading-band validation and protection of schemes in use;
  - axe checks.
- **Dashboard, Reports and Settings (8 tests):**
  - dashboard counts against the seeded data;
  - the chart value (58.0%) and its tooltip and table;
  - class, student and exam reports with checked CSV contents;
  - school and system settings saved and audited;
  - turning off account requests makes the server refuse a new request;
  - a teacher sees the maintenance notice;
  - profile changes;
  - announcement audience rules;
  - audit-log filter and Next/Previous paging;
  - full export, then a restore that applies valid reference data, rejects an invalid class and ignores a tampered result;
  - a file that is not an export is refused;
  - axe checks.

**Real bugs found and fixed while testing:**
- The replacement username was unreadable; it now uses `-R2`, `-R3`.
- A validation error was logged as a console error.
- The chart's reference line and ticks did not line up with the bars. Found by looking at screenshots; the layout now uses exact positions.

### Pending

- Teacher portal (Phase 7) and student portal (Phase 8), including showing announcements on their dashboards.
- The examination engine (Phase 9) will use the autosave interval and the exam-active hook.
- The owner actions listed under Phase 5 still apply (Firebase project, rules deployment, admin promotion).

### Known issues / notes

- Reports and the dashboard load the relevant collections whole. That is fine for one school (hundreds of pupils) on the free plan, but not designed for thousands of records.
- The JSON export is a snapshot made in the browser. Keep it on a protected school device; it cannot restore accounts or results by design (D8).
- The bar chart has no dark-mode variant, because BSEMS has a single light theme.

---

## Phase 7 — Teacher portal

A teacher sees only what an administrator has assigned to them. That limit is enforced by the Security Rules, not only hidden in the screens.
Nothing is simulated. Submissions, manual marking and the Results menu stay as labelled placeholders until Phase 10.

### Completed

- **Question model (`core/questions.js`, pure and unit-tested):**
  - validates all seven stored question types (multiple choice, true/false, multiple response, fill in the blank with several blanks, matching, short answer, theory);
  - any type can carry a picture ("image-based" questions);
  - the **compiler** builds the question paper and the separate answer key. The paper never contains `correct`, `acceptedAnswers`, `markingGuide`, `partialCredit` or `caseSensitive`, and matching answers are mixed up in a fixed, seeded order.
- **Pictures without Firebase Storage (`core/image.js`):**
  - the file type is checked from its first bytes (SVG and GIF are refused);
  - the picture is re-drawn on a canvas, which strips hidden metadata, shrunk to at most 1024 px, and saved as WebP (JPEG fallback) of at most 240 KB in a `media` document;
  - alternative text is required.
- **Question bank:**
  - shows your own questions plus questions other teachers wrote for your subjects;
  - filters for subject, level, type, status and author;
  - edit, archive/restore and delete your own questions; copy a shared question into your own bank.
- **Question editor:**
  - fields change with the question type;
  - an "Insert blank" button;
  - option and pair rows with accessible labels;
  - a live pupil-view preview showing the answer summary;
  - "Save and write another".
- **Exam builder:**
  - offers only class and subject pairs the teacher teaches;
  - details, whole class or selected pupils, shuffling, grading scheme;
  - a proposed window in Ghana time (it must be at least the exam's duration);
  - picks only *Ready* questions for that subject and level, which can be reordered.
  - "Save draft" stores the exam, paper and key together. "Submit for approval" requires a proposed time and at least one question, then writes the paper, key and status in one batch. After that, the rules lock all three.
- **Manage examinations:**
  - status badges;
  - edit drafts and returned exams;
  - preview, copy as a new draft, delete drafts (the paper and key go with them).
- **Scheduling requests:** the requested window and the decided window side by side; the administrator's note on returned exams, with a "Revise" link.
- **Preview:**
  - the paper exactly as pupils will see it, pictures included;
  - an optional "Show the correct answers" switch;
  - print.
- **Dashboard:**
  - classes, pupils, ready questions and exams awaiting approval;
  - upcoming and open exams;
  - items needing attention (drafts, returned exams);
  - announcements, plus "Post to my class", which the rules allow only for the teacher's own classes.
- **Academics:** My classes, My subjects, and Students (filtered by class, with a CSV class list). Pupils outside the teacher's classes cannot be read.
- **Profile** (shared with the administrator portal) and **change password**.
- The administrator's exam detail page now shows a readable answer summary for every question type.

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **72 / 72 passed** (7 new: question validation per type, normalising, paper/key compilation and leak check, seeded shuffle, image size helpers and type sniffing) |
| Security Rules | `npm run test:rules` | **78 / 78 passed** (rules unchanged in Phase 7) |
| End-to-end (Chromium, Auth + Firestore emulators) | `npm run test:e2e` | **89 / 89 passed** (8 new for Phase 7) |
| Secret scan | `npm run check:secrets` | **Passed** (139 files) |

**What the Phase 7 end-to-end tests cover** (real browser, real rules, fictional data):
- **Question editor:**
  - creates each type through the UI, then checks the stored shape: multiple choice, multiple response with part marks, true/false, fill in the blank with two blanks, matching, short answer, theory, and a multiple-choice question with an uploaded 1600 × 900 PNG;
  - the picture is stored re-encoded at 1024 × 576 with its alt text;
  - validation messages appear for a missing correct option, marking guide or alt text.
- **Question bank:**
  - an English teacher cannot see or read Mathematics questions, and the rules refuse a question for a subject they do not teach;
  - archive, restore and delete.
- **Exam builder:**
  - only assigned class and subject pairs are offered;
  - window validation;
  - the draft is saved, then submitted;
  - the paper has **no answer fields**, the key has the correct answers, total marks match, the order is kept, and the matching column is mixed up;
  - after submission the rules refuse changes to the key, exam and deletion;
  - the administrator returns the exam with a note; the teacher sees the note, revises and resubmits.
- **Preview, copy and delete:**
  - answers are hidden until switched on, and the picture shows;
  - copy creates a draft without a window;
  - deleting a draft removes the exam and its answer key;
  - another teacher sees none of these exams and cannot read an answer key.
- **Academics:**
  - only Basic 6 A and Basic 9 A (12 pupils) are listed;
  - a Basic 4 pupil's record is refused by the rules.
- **Dashboard:**
  - the counts;
  - the attention list;
  - a class announcement is posted, read by a Basic 9 pupil, then deleted;
  - a forged announcement to a class the teacher does not teach is refused.
- **Profile:** a teacher's name change is saved; a self-promotion to administrator is refused.
- **Accessibility:** axe finds no serious violations on ten teacher pages and on a phone-sized preview, which also has no sideways scrolling.

### Pending

- Submissions, manual marking, class results, performance analysis and submitting results for approval (Phase 10).
- The student portal and taking exams (Phases 8–9).
- The owner actions listed under Phase 5 still apply.

### Known issues / notes

- **Teachers cannot create pupil logins.** Plan decision D2 mentions administrators and teachers, but the rules allow only administrators to create accounts, so an administrator does it. Allowing teachers would need a rules change, which I have not made without your approval.
- Teacher announcements are posted from the dashboard rather than from a separate menu item.
- Pictures are stored inside Firestore documents (base64, at most about 240 KB each). On the free plan, keep the number of large pictures modest: each one counts towards the 1 GiB storage limit and is downloaded with the paper.
- A teacher who loses an assignment keeps their questions, but can no longer use them in a new exam for that class and subject.

---

## Phase 8 — Student portal

A pupil sees only examinations meant for them and only their own **published** results. The Security Rules enforce this, not just the screens.
Answering an examination (the exam room) was added in Phase 9.

### Completed

- **Dashboard:**
  - greets the pupil by first name, with their class and term;
  - "Open now" examination cards, "Coming up", "My latest results", and announcements for everyone or the pupil's class.
- **Examinations:**
  - Available now, Upcoming and History as simple cards: subject, title, time, duration, number of questions and marks, and status;
  - status is one of Open now, Started, Submitted, Time ran out or Missed, with the published result where there is one;
  - a details page shows the window, time allowed and teacher's instructions, plus short tips written for children.
- **Results:**
  - My results, filtered by term;
  - one result: score, percentage, grade and remark, then marks and teacher comments for each question;
  - if the administrator released the answers, the full paper is shown read-only, with the pupil's own answers filled in and the correct answers marked. Otherwise only marks and comments are shown.
- **Subject performance:** average, best and lowest per subject and the latest grade, as a bar chart against the 50% pass mark plus a table.
- **Results summary:** examinations, overall average, best subject and the subject needing most practice; printable with the school name and pupil details.
- **Profile:**
  - read-only: name, admission number, class, sign-in name and guardian;
  - a note to ask the class teacher to correct anything wrong, and a link to change password.
- **Age-appropriate layout (D14):**
  - Basic 1–6 pupils get 18 px text and 44 px touch targets throughout; Basic 7–9 get the standard student sizes (17 px);
  - simple wording and cards instead of dense tables.
- **Rules tightened:**
  - a pupil can no longer read the details of a *group* examination they are not part of. Before, any classmate could read its title and times (never its questions).
  - list queries must now say "whole class" (`studentIds == null`) or "includes me" (`studentIds array-contains <own id>`), and two matching indexes were added;
  - pupils may also read their class's *archived* examinations, so their history keeps exam titles.
- **Admin reports fix** (found while testing): the student report, class report and audit log now ignore a slow, outdated response. Previously, switching class quickly could show the previous class's figures.

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **75 / 75 passed** (3 new: sorting exams into available/upcoming/history, group assignment, subject and overall summaries) |
| Security Rules | `npm run test:rules` | **79 / 79 passed** (1 new: group examinations and the required list filters) |
| End-to-end (Chromium, Auth + Firestore emulators) | `npm run test:e2e` | **95 / 95 passed** (6 new for Phase 8) |
| Secret scan | `npm run check:secrets` | **Passed** (145 files) |

The Phase 6 dashboard/reports test file was also run 6 more times in a row after the reports fix: all passed. Before the fix it failed now and then.

**What the Phase 8 end-to-end tests cover** (real browser, real rules, fictional data):
- **Dashboard:**
  - only the pupil's open examination, coming-up items, two published results (not the unpublished one) and announcements;
  - nothing from another class or another pupil's group;
  - 18 px text for a Basic 6 pupil; a Basic 9 pupil sees only Basic 9 examinations, at the standard size.
- **Lists and details:**
  - upcoming order;
  - history states (Missed, Submitted with result, unpublished without result);
  - the details page;
  - another pupil's group exam shows "not found";
  - the rules refuse that exam, another class's exam, an unfiltered list, the paper and key of an open exam, and a classmate's attempt.
- **Results:**
  - only the pupil's two published results;
  - a released result shows the five questions with the pupil's answers, correct answers and the teacher's comment, all read-only;
  - an unreleased one shows only marks and comments;
  - an unpublished one is "not available";
  - the rules refuse a classmate's result, an unpublished result, an unfiltered list, an unreleased paper and any write; they allow the released key.
- **Subject performance and summary:** chart values, table values, the summary figures and the print-only header.
- **Profile:** read-only details; the pupil cannot change their class or role or their student record.
- **Phone (360 px) and accessibility:** on all 12 student pages, axe finds no serious violations, there is no sideways scrolling, and every button and field is at least 44 px tall.

### Pending

- ~~The exam room~~ — done in Phase 9.
- Results reach pupils after marking and publication (Phase 10). Until then, demo results exist only in the tests, because the demo seed has none.
- The owner actions listed under Phase 5 still apply. **The rules and indexes changed in this phase, so deploy both again.**

### Known issues / notes

- Pupils' names and details are read-only to them by design; the school corrects them.
- Teacher names are not shown to pupils, because pupils cannot read staff accounts under the rules.

---

## Phase 9 — Examination engine

A pupil can now sit an examination from start to hand-in. The **Security Rules decide everything that matters**: whether the exam is open, the deadline (on server time), one attempt per pupil, and that nothing changes after hand-in. The page only helps the pupil and keeps their answers safe.

### Completed

- **Exam room** (`/student/exam.html?id=…`): a focused page without the portal menu, reached from "Start" / "Continue" on the exam cards and the exam details page.
  - **Before starting:** the time allowed, number of questions and marks, closing time, the teacher's instructions and plain tips. "Start the examination" asks for confirmation; the attempt is created on the server, which records the start time.
  - **Answering:** one question at a time, for all seven question types. Pictures open larger in a dialog ("tap to enlarge"). Questions and options appear in the order the teacher chose, shuffled the same way every time for the same pupil if shuffling is on.
  - **Question palette:** answered, not answered, flagged and current question, each named for screen readers (for example "Question 3, answered, flagged"). There are Previous / Next buttons, "Flag for review", and keyboard shortcuts Alt + N, Alt + P and Alt + F.
  - **Review screen:** every question with its Answered / Not answered / Flagged state and a "Go to" button, then "Hand in". The confirmation says how many questions are unanswered and flagged.
  - **After hand-in:** a confirmation page with the time it was handed in and a reference code. Opening the exam again shows this page; there is no second attempt.
- **Timer on server time:**
  - the page measures the difference between the device clock and the server clock from the server's own timestamps (when the attempt starts, and again on every return), so a wrong or changed device clock does not change the time left;
  - the deadline is the start time + time allowed, or the closing time of the window if that is earlier;
  - screen readers hear "10 minutes left", "5 minutes left" and "1 minute left"; the timer turns red-on-white in the last 5 minutes;
  - at zero, the answers are handed in automatically.
- **Saving and recovery:**
  - every change is written straight away to a copy on the device (`localStorage`);
  - it is sent to Firestore at the autosave interval from Settings (default 15 s), and when the pupil moves to another question, presses "Save and leave" or hands in;
  - the indicator in the top bar reads "Saved 10:42", "Saving…", "Not saved yet" or "Offline — your answers are kept on this device";
  - when the connection returns, unsaved answers are sent at once;
  - on return (reload, closed tab, new sign-in on the same device), the device copy and the server copy are merged: the device copy wins only if it has unsaved changes and is not older than the server copy. The pupil goes back to the question they were on, with "Welcome back. Your answers from this device were restored." The time left is worked out again from the server;
  - the device copy is deleted after hand-in.
- **Deadline handling:** a save after the deadline (plus the 60-second grace period) is refused by the rules. The page then says time is up and that the answers saved before the deadline are the ones that will be marked.
- **Leaving the page:** each time the pupil switches tab or app, a counter on the attempt goes up. It is for information only; teachers see it and nothing is penalised automatically. The browser warns before closing the tab with unsaved answers.
- **No sign-out during an exam:** while an exam is running, the exam room counts as activity, so the 30-minute inactivity sign-out in another BSEMS tab does not end the session.
- **Live monitoring:**
  - shared by the administrator (Examinations › Live monitoring) and now also the teacher who owns the exam (Manage examinations › "Monitor", and a "Monitor" link on the dashboard while the exam is open);
  - for every pupil: status (Not started, Writing, Handed in, Time ran out), questions answered, last save, an estimate of time left, and the number of times they left the page;
  - a "Pause live updates" button stops the listener (to save free-plan reads) and "Resume live updates" starts it again;
  - "Close attempt" appears only after a pupil's deadline and grace period have passed. It marks the attempt "Time ran out" and keeps the saved answers for marking;
  - the rules let a teacher see only attempts for their own exams.
- **Fixes found while building:** a cleared matching choice no longer sends an empty value that Firestore would refuse. Pictures open in a dialog instead of a link that browsers block.

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **81 / 81 passed** (6 new: deadline, clock offset and time left, per-pupil shuffling, answered/progress, cleaning answers, device/server merge, reference code) |
| Security Rules | `npm run test:rules` | **79 / 79 passed** (the attempt rules were already covered in Phase 3) |
| End-to-end (Chromium, Auth + Firestore emulators) | `npm run test:e2e` | **101 / 101 passed** (6 new for Phase 9) |
| Secret scan | `npm run check:secrets` | **Passed** |

**What the Phase 9 end-to-end tests cover** (real browser, real rules, fictional data):
- **All question types:** a pupil answers an 8-question paper containing all seven types and a picture (enlarged and closed), reloads in the middle and comes back at the same question with the same answers, flags a question, uses a keyboard shortcut, reviews and hands in. The test then checks the exact answers stored on the server, that the device copy was deleted, that the confirmation is shown again on return, and that the rules refuse a second attempt, a resubmission and reading the answer key.
- **Offline:** answers given while offline stay on the device and do not reach the server. When the connection returns they are saved. Answers given offline, followed by closing the tab and signing in again on the same device, are recovered and saved.
- **Skewed clock:** with the device clock set 25 minutes slow, the timer still shows about 30 minutes, not 55.
- **Deadline:** in a window that closes about 75 seconds after starting, the answers are handed in automatically; the hand-in time is within the deadline. A pupil whose time ran out long ago sees "Time is up", and the rules refuse their save.
- **Teacher monitoring:** statuses, answered counts, time up, the left-page count, pause and resume, and closing an expired attempt (checked on the server). Another teacher sees "not found" and the rules refuse their query.
- **Phone (360 px) and accessibility:** before starting, while answering, on the matching question, while offline and on the review screen. axe finds no serious violations, there is no sideways scrolling, every target is at least 44 px tall, and the timer stays on screen.

### Pending

- ~~Marking and publishing results~~ — done in Phase 10.
- The owner actions listed under Phase 5 still apply (the rules and indexes did not change in this phase).

### Known issues / notes

- **The time-left figures in live monitoring are estimates** from the viewer's device clock. The rules enforce the real deadline.
- **Maintenance mode does not stop examinations.** Stopping a pupil in the middle of an exam would do more harm than good. Administrators should close or reschedule exams before maintenance.
- **When offline, the Firebase SDK tries to load a small test image from google.com,** which the strict security policy blocks. This is harmless and appears only in the browser console.
- **The device copy is kept in the browser of the device used.** If a pupil changes device while offline, unsaved answers stay on the first device until it connects again.
- **Reference codes** are short, readable codes derived from the attempt; they are for the pupil to quote, not a security feature.

---

## Phase 10 — Marking and results

Results now flow from handed-in papers to pupils:
1. the teacher marks (automatically, then by hand);
2. the teacher submits;
3. the administrator approves or returns them;
4. the administrator publishes, optionally releasing the correct answers.

There is no free trusted server on the Spark plan, so **marks are computed in the teacher's browser**, which is allowed to read the answer key. The **Security Rules check every stored result**:
- only the exam's owner may write it, and only while marking is open;
- only for a pupil the exam was set for;
- the total must equal automatic + teacher marks and must not exceed the exam's marks;
- there are no teacher changes after submission;
- pupils can read a result only after publication.

Nothing a pupil's browser computes is ever stored as a mark.

### Completed

- **Marking engine** (`public/js/core/marking.js`, pure functions):
  - multiple choice and true/false: exact match;
  - multiple response: all-or-nothing, or partial credit if the question allows it (right choices minus wrong choices, as a share of the right answers, never below 0);
  - matching: credit for each correct pair;
  - fill in the blank: credit for each blank; answers are compared after trimming, collapsing spaces, Unicode normalising and ignoring case (unless the question is case-sensitive), and any accepted alternative counts;
  - short answer: a **suggested** mark (full marks if it matches an accepted answer), which the teacher must confirm;
  - theory: marked by the teacher, with the marking guide shown;
  - a blank answer gets 0 with nothing to confirm;
  - partial marks are rounded down to hundredths, so they never add up to more than the question is worth;
  - percentage, grade and remark come from the examination's grading scheme.
- **Submissions** (teacher › Examinations › Submissions): every examination that has been held. Each one opens a page with four steps:
  1. **Start marking.**
  2. **Run automatic marking.** It marks every handed-in or timed-out paper. Once the window has closed, pupils who never handed in are recorded as absent. Running it again keeps the teacher's marks, changes and comments.
  3. **Manual marking**, which shows how many pupils still have questions to mark.
  4. **Submit for approval.** Disabled until the window has ended, nobody is still writing, every pupil has a result and nothing is left to mark. The page lists exactly what is missing.

  The page also lists each pupil with their attempt (handed in, time ran out, writing, did not sit), score and marking state.
- **Manual marking:**
  - one pupil per page, showing the question, the pupil's answer and the correct answer or marking guide;
  - a marks box (0 to the question's marks, quarter marks allowed) and an optional comment for each question;
  - automatic marks can be changed, which is shown as "Changed by you";
  - "Save and next pupil" jumps to the next pupil with questions to mark; there is also "Save and stay", a pupil picker, previous/next pupil buttons, and progress such as "Pupil 2 of 6 · 3 pupils still to mark";
  - a theory question left empty stays "to mark";
  - every save is recorded in the audit log, with the old and new marks.
- **Class results:**
  - every examination with results, with the class average;
  - per examination: each pupil's score, percentage, grade, remark and marking state;
  - pupils who sat, class average, highest and lowest, and pass rate (50%+);
  - CSV export, protected against spreadsheet formulas.
- **Performance analysis:**
  - pupils marked, average and median, highest and lowest, and pass rate;
  - a chart of the average mark per question, as a share of its marks, naming the three questions pupils found hardest;
  - the spread of scores in 10-point bands, and the number of pupils per grade;
  - every chart has a "Show as table" view;
  - a warning appears while some answers are still unmarked.
- **Submit for approval:** every examination being marked, with its checklist and a Submit button. A note from the administrator is shown when results come back. Submitted results are listed under "Waiting for the administrator".
- **Administrator side** (built in Phase 6, now tested with real teacher-marked results): approve, return with a note, correct a mark (audited), publish (optionally releasing answers), and unpublish.
- **Pupils:** a published result shows the score, grade, the teacher's comment for each question, and (if released) the paper with the correct answers.
- **Rules tightened:** a group examination accepts results only for the pupils it was set for.
- **Marks shown consistently:** up to two decimals without trailing zeros ("9", "9.5", "9.75") on both teacher and pupil pages.

### Tests executed (2026-12-21, in the Claude Code cloud environment)

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **93 / 93 passed** (12 new for the marking engine) |
| Security Rules | `npm run test:rules` | **80 / 80 passed** (1 new: group examinations take results only for their pupils) |
| End-to-end (Chromium, Auth + Firestore emulators) | `npm run test:e2e` | **105 / 105 passed** (4 new for Phase 10) |
| Secret scan | `npm run check:secrets` | **Passed** (157 files) |

**What the new unit tests cover:**
- every question type;
- partial credit, including "never below 0";
- normalisation (spaces, case, full-width letters) and case-sensitive blanks;
- short-answer suggestions;
- blank answers;
- rounding that never exceeds a question's marks;
- totals, percentage and grade under **both** default grading schemes, which give different grades for the same score;
- teacher marks, overrides and comments kept when automatic marking runs again;
- absent and timed-out pupils;
- the submit checklist;
- per-question statistics.

**What the Phase 10 end-to-end tests cover** (real browser, real rules, fictional data):
- **Teacher marking:**
  - on an examination that has been held, with pupils who handed in, ran out of time, handed in a blank paper, were still writing, or never started: start marking, then automatic marking. The server values are checked, including absent pupils and no result for the pupil still writing;
  - the checklist blocks submission;
  - manual marking refuses 5 out of 4, then saves 3.5 with a comment (total, percentage, grade and audit entry checked);
  - a short-answer suggestion is confirmed;
  - the late attempt is closed in live monitoring and marked by running automatic marking again, with the teacher's marks kept;
  - submit, after which the marking page is read-only and the rules refuse a change.
- **Approval cycle:**
  - the pupil cannot read the result before publication;
  - the administrator returns the results with a note, and the teacher sees the note, changes a mark and resubmits;
  - the administrator approves and publishes with answers released;
  - the pupil sees 9.5 / 10 and the teacher's comment, but not a classmate's result.
- **Class results and analysis:** the class average, table rows and CSV contents, and the per-question chart values (including the hardest question).
- **Access:** another teacher sees "not found" and is refused the results and the answer key.
- **Layout:** the marking page on a 360 px phone has no sideways scrolling.
- **Accessibility:** axe finds no serious violations on the submissions page, the marking page, class results, analysis and submit pages.

### Pending

- Integration and quality assurance across all portals (Phase 11), then Netlify deployment (Phase 12).
- The owner actions listed under Phase 5 still apply. **The rules changed in this phase (one condition on results), so deploy them again.** The indexes did not change.

### Known issues / notes

- **Residual risk (as stated in the plan):** an approved teacher could enter wrong marks. This is limited by administrator approval, the audit log of every mark change, and the lock after submission.
- **Individual per-question entries are not checked by the rules.** Only the totals, the owner and the lock are. The administrator sees the totals when approving.
- **"Submit for approval" requirements are checked in the browser.** The rules only check the order of the status steps. An incomplete submission would still need the administrator's approval, and they can return it.
- **Marking very large classes:** automatic marking writes all results in one batch, which allows up to about 490 pupils per examination. That is well above a basic school class.

---

## Phase 11 — Integration and quality assurance

The full report, with figures, is in [`docs/QA_REPORT.md`](QA_REPORT.md). The saved output of every run is in [`docs/qa/`](qa/).

### Completed

- **Free-tier usage page** (Admin → Settings → Free-tier usage). This was planned in PROJECT_PLAN §8 but had not been built until now. It shows:
  - the Spark allowances and what happens when one runs out;
  - a link to the real figures in the Firebase console;
  - a tested estimate of one examination's reads and writes;
  - document counts per collection;
  - tips for keeping usage low.
- **Closed early counts as ended.** If the administrator closes an examination early, the teacher can mark and submit straight away instead of waiting for the original end time.
- **No more blocked Google script.** Auth no longer loads Google's pop-up sign-in helper, which BSEMS never uses and the CSP blocked. Every page's console is now clean, and the Lighthouse best-practices score is 100.
- **Preconnect** to the Firebase SDK host on every page.
- **Wording:** a stale "built in Phase 9" hint was replaced.
- **New tests:**
  - a whole-life journey through the UI across all three portals;
  - a crawl of every menu page for each role at desktop and phone sizes (errors, sideways scrolling, axe);
  - a test of the usage page;
  - unit tests for the usage estimate and the closed-early rule;
  - a page-weight measurement (`npm run qa:weight`).
- **Lighthouse** run on the public pages.
- **Manual cross-browser checklist** written for you (in the QA report).

### Tests run in this phase

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **96 / 96 passed** |
| Security Rules | `npm run test:rules` | **80 / 80 passed** (rules unchanged) |
| End-to-end (Chromium, Auth + Firestore emulators) | `npm run test:e2e` | **110 / 110 passed** (5 new) |
| Secret scan | `npm run check:secrets` | **Passed** (164 files) |
| Page weight | `npm run qa:weight` | **Passed**: 330–422 KiB compressed per first load, including the 251 KiB Firebase SDK |
| Lighthouse (mobile preset) | temporary install, not a dependency | Sign-in page: performance 89, accessibility 100, best practices 100 |

### Pending

- **Manual checks on Firefox, Safari and real phones**, using the checklist in the QA report. Only Chromium is available here.
- Netlify deployment (Phase 12) and live testing on the real Firebase project (Phase 13).
- The owner actions listed under Phase 5 still apply. Deploy the rules (they changed in Phases 8 and 10) and the indexes (they changed in Phase 8). **Phase 11 did not change the rules or indexes.**

### Known issues / notes

See §6 of the QA report. The main ones are:
- tested against the emulators and Chromium only;
- marking runs in the teacher's browser, protected by the rules, administrator approval and the audit log;
- LCP is about 3.5 s on simulated slow 4G, because the Firebase SDK loads first;
- usage figures are an estimate, because the browser cannot read Google's live counters.

---

## Phase 12 — Netlify deployment

### Completed (in the repository)

**Production headers checked against what Netlify will do:**
- **CSS caching.** CSS was cached for a week under `/assets/*`. Because file names do not change between deploys, users could have got new JavaScript with week-old CSS. Now only fonts and images are cached long; CSS, JavaScript and HTML are revalidated on every visit.
- **HSTS** (`Strict-Transport-Security`) added.
- **CSP tightened:** `frame-src` removed. No third-party frames are needed since Phase 11 removed the Google pop-up helper.

**Back/forward cache:**
- **The problem:** the QA report said HTML is sent `no-store`, but only the local dev server did that. On Netlify, pressing Back after signing out could have restored the old portal page from the browser's back/forward cache without re-checking the sign-in.
- **The fix:** every page now reloads itself when it is restored that way.
- **The dev server now copies Netlify's caching and `_redirects`,** so the tests run under the same conditions as the live site. The existing sign-out → Back test covers the reload.

**New commands:**
- **`npm run check:config`** checks that the public Firebase web config is filled in and well formed before a deployment. It has unit tests and currently (correctly) reports the placeholders.
- **`npm run verify:deploy -- <url>`** checks a deployed site without any account or password:
  - HTTPS;
  - every header exactly as in `_headers`;
  - caching;
  - the redirect and 404 pages;
  - that `_headers` and `_redirects` are not served;
  - the config on the site;
  - no console errors or CSP violations on any public page;
  - that portals send signed-out visitors to sign in;
  - a real Firebase Auth round trip, using a fictional `.invalid` account.

  Two end-to-end tests check the checker itself: it passes all 38 checks on a correctly served copy, and it catches a missing header and stale-cached CSS on a misconfigured one.

**Documentation:** [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) is the step-by-step owner guide, free plans only. It splits the work between you and Claude.

### Tests run in this phase

Saved output is in `docs/qa/phase12/`.

| Suite | Command | Result |
|---|---|---|
| Unit | `npm run test:unit` | **100 / 100 passed** (4 new: config check, caching and HSTS headers) |
| Security Rules | `npm run test:rules` | **80 / 80 passed** (rules unchanged) |
| End-to-end (Chromium, Auth + Firestore emulators) | `npm run test:e2e` | **112 / 112 passed**. Two are new, for `verify:deploy`. Every browser test now runs with Netlify's caching. |
| Secret scan | `npm run check:secrets` | **Passed** (175 files) |

### Firebase project connected

- **Done by the owner:**
  - created the Firebase project `bsems-demo` on the Spark (no-cost) plan;
  - turned on Email/Password sign-in;
  - created the Firestore database in production mode;
  - registered the web app.
- **Done by Claude:**
  - put the four public web-config values in `public/js/config/firebase-config.js`;
  - checked them with `npm run check:config` (passed);
  - re-ran the unit tests (**101 / 101 passed**, with one test now checking the committed config) and the end-to-end tests (**112 / 112 passed**; on localhost the site still uses only the emulators);
  - re-ran the secret scan (**passed**).

### Waiting for the owner

These steps need your own Google, GitHub and Netlify sign-ins; see `docs/DEPLOYMENT.md`:
1. ~~Create the Firebase project on Spark~~ (done)
2. ~~Send Claude the four public web-config values~~ (done)
3. Merge pull request #1 into `main`, after Claude commits the config.
4. Deploy the rules and indexes from Google Cloud Shell.
5. Create the Netlify site from `main`.
6. Add the authorised domain and the email action URL.
7. Create the first administrator.

**Then Claude** runs `verify:deploy` against the live address. Claude will ask you to allow that one host for this sandbox, then save the output in `docs/qa/deploy-verify.txt`.

### Where we stopped (paused by the owner)

| Step | Status |
|---|---|
| Merge into `main` (pull request #1) | Done |
| Security rules and 20 indexes deployed to `bsems-demo` (from Google Cloud Shell) | Done; checked in the console (rules live, indexes enabled) |
| Netlify site from `main`, made public | Done: **https://bsems-demo.netlify.app** (Netlify's preview shows the BSEMS sign-in page) |
| Authorised domain `bsems-demo.netlify.app` in Firebase Auth | Done |
| Custom email action URL (`/auth-action.html`) | **Not set.** The console showed "An error occurred updating action URL" twice, even with the domain authorised. Emails use Firebase's standard handler page, which works. This is cosmetic; retry later. |
| Email template sender name | Set to "BSEMS" |
| First administrator (Part I) | Done: the admin portal and first-run setup opened on the live site |
| `verify:deploy` against the live site (Part J) | To do. Needs the owner to approve this sandbox reaching `bsems-demo.netlify.app` |

### First live check (Part J, first run)

`npm run verify:deploy` reached the live site through a dedicated sandbox environment. It allows only `bsems-demo.netlify.app` and Firebase's three sign-in and database hosts, and the owner approved it.

**36 of 46 checks passed:**
- HTTPS and every security header;
- caching, the redirect and the 404 page;
- the config on the site;
- portal guards;
- a real Firebase Auth round trip.

**10 checks failed, all for the same reason.** On the free plan, Netlify adds a "Hosted on Netlify" badge script to every page (`/.netlify/scripts/hud`). The badge builds itself from one inline `<script>` and one inline `<style>`, which our policy blocked, so each page logged two CSP errors. Netlify's own code states that the badge is part of the free plan and cannot be hidden.

**Owner decision: allow the badge.**

**First attempt (merged in PR #2): allow both blocks by sha256 hash. It did not hold.**
- `verify:deploy` then passed 46/46, but only because it tested one screen size (1280×720).
- A follow-up check found the badge's `<style>` changes with the screen size: 1280, 768 and 360 pixels wide each gave a different hash.
- On other sizes the badge's script ran but its styles were blocked. On phones, the badge's unstyled text then spilled over the Sign in button.

**Second fix (owner decision): `style-src 'self' 'unsafe-inline'`.**
- The badge's script stays pinned by its hash, which is the same at every size. Inline scripts remain forbidden.
- A hash in `style-src` would make browsers ignore `'unsafe-inline'`, so the style hash was removed.
- A new unit test keeps BSEMS's own HTML free of `<style>` blocks, `style=""` attributes and inline scripts, so the relaxation only serves the badge. BSEMS never inserts user-supplied text as HTML.
- **Previewed on the live site** by rewriting the policy in the test browser only: a neat "Powered by Netlify" button in the corner, and no console errors at desktop, tablet and phone sizes.
- `verify:deploy` now checks every public page at both desktop and phone size, and waits for the badge. Against the live site as it stood (hash-only policy), it correctly failed the six phone-size pages, plus the expected header mismatch, because the site doesn't have the new policy yet.
- **Tests:** unit **102 / 102**, end-to-end **112 / 112**, secret scan passed.
- **Takes effect** once this branch is merged into `main`. `verify:deploy` is then run again.

The owner has also completed **Part I**: the first administrator (Atiah Hannah) was created on the live site through Request an account and email verification, then promoted in the console. The first-run setup page appeared.

### Acceptance — met on the live site

Evidence:
- final `verify:deploy` run: **52 / 52 passed** ([docs/qa/deploy-verify.txt](qa/deploy-verify.txt));
- live screenshots: [desktop](qa/phase12/live-signin-desktop.png), [phone](qa/phase12/live-signin-phone.png).

| Criterion | How it was checked | Status |
|---|---|---|
| Site loads over HTTPS | `verify:deploy`: HTTPS, HSTS and every security header, on every page | **Met** |
| CSP shows no violations in the console | `verify:deploy`: every public page at desktop and phone size, with a CSP-violation listener and time for Netlify's badge to load | **Met** |
| Login works on the live domain | `verify:deploy`: a real Firebase Auth round trip from the live domain. The owner then signed in to the live site with their own administrator account, which opened the admin portal and first-run setup | **Met** |

### Known issues / notes

- **`styleguide.html` will be public.** It is the component reference page and holds no data.
- **Live checks from this sandbox:** they run in a separate sandbox environment the owner approved. It allows only `bsems-demo.netlify.app` and Firebase's sign-in and database hosts.
- **Netlify badge:** Netlify adds a "Powered by Netlify" badge on the free plan. The CSP allows the badge's one inline script, pinned by hash, and inline styles. BSEMS's own pages stay free of inline code, which a unit test enforces.
- **Email links still use Firebase's default page:** the custom action URL would not save. This is cosmetic and can be retried later.
