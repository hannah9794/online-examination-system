# BSEMS — Project Plan (Phase 1: Architecture and Planning)

**Project:** Design and Development of an Online Examination System for Basic Schools
**System name:** Basic School Examination Management System (BSEMS)
**Scope:** Basic 1 to Basic 9, Ghana, one school, academic demonstration with a small number of users
**Repository:** `hannah9794/online-examination-system`
**Planning branch:** `claude/fervent-hamilton-bdamhf`
**Status:** Approved by the project owner on 2026-12-21, with decisions D1–D16 accepted as recommended. Progress is tracked in `docs/PROGRESS.md`.

---

## Contents

1. [Repository verification](#1-repository-verification)
2. [Feasibility assessment](#2-feasibility-assessment)
3. [System architecture](#3-system-architecture)
4. [Project folder structure](#4-project-folder-structure)
5. [Firestore database design](#5-firestore-database-design)
6. [Authentication and authorisation strategy](#6-authentication-and-authorisation-strategy)
7. [Examination and marking strategy](#7-examination-and-marking-strategy)
8. [Free-tier compatibility](#8-free-tier-compatibility)
9. [Security risks and practical limitations](#9-security-risks-and-practical-limitations)
10. [Conflicting or missing requirements (decisions needed)](#10-conflicting-or-missing-requirements-decisions-needed)
11. [UI/UX design system](#11-uiux-design-system)
12. [Implementation roadmap and acceptance criteria](#12-implementation-roadmap-and-acceptance-criteria)
13. [Testing strategy](#13-testing-strategy)
14. [Git and deployment workflow](#14-git-and-deployment-workflow)
15. [Actions requiring the project owner](#15-actions-requiring-the-project-owner)

---

## 1. Repository verification

| Check | Result |
|---|---|
| Repository access | Confirmed: cloned, fetched and on a writable branch |
| Branches | `main` (Initial commit `db83400`), `claude/fervent-hamilton-bdamhf` (same commit) |
| Existing files | `README.md` only (title and one-line description) |
| PR template / CI config | None |
| Local tooling available for development | Node.js 22, Java runtime (the Firebase Emulator in firebase-tools 16 needs Java 25+), Chromium + Playwright |

The README will be rewritten in Phase 2 with setup, configuration and deployment instructions.

---

## 2. Feasibility assessment

**Overall verdict: feasible** with the approved stack (HTML5, CSS3, vanilla JavaScript, Firebase Authentication, Cloud Firestore, Firestore Security Rules, GitHub, Netlify), **provided the adjustments in Section 10 are accepted.**

| Area | Feasible on free tiers? | Notes |
|---|---|---|
| Static front end on Netlify | Yes | No build step needed; Netlify serves the `public/` folder over HTTPS on a `*.netlify.app` subdomain |
| Email/password authentication | Yes | Firebase Auth on Spark |
| Persistent data storage | Yes | Cloud Firestore on Spark, within daily quotas (Section 8) |
| Role-based access enforced at the database | Yes | Firestore Security Rules that look up the user's profile document |
| Trusted deadlines | Yes | Rules can compare against `request.time` (server time), so the client clock is not trusted |
| Duplicate submission prevention | Yes | One deterministic attempt document per student per exam; rules block changes after submission |
| Answer key protection | Yes | Answer keys live in documents students cannot read |
| **Server-side automatic marking** | **No** | Cloud Functions need the paid Blaze plan. Auto-marking will run in the **teacher's** browser (a trusted role), not the student's. See Section 7 |
| **Image storage in Cloud Storage** | **Not assumed** | Cloud Storage for Firebase now needs a Blaze-plan project for default buckets, so we don't rely on it. Images will be compressed and stored inside Firestore. See Section 7.6 |
| **Admin creating/resetting/disabling Auth accounts** | **Partly** | Without the Admin SDK (server only), an admin cannot change another user's password or disable their Auth account. Workarounds in Section 6 |
| Full-text search | Partly | Firestore has no full-text search; we'll use prefix search on normalised name fields plus filtering on the loaded page |
| Scheduled backups | No | Managed backups need Blaze; the admin gets a manual JSON export/import tool instead |

---

## 3. System architecture

### 3.1 Overview

```
┌────────────────────────── Browser (HTML5 / CSS3 / vanilla JS ES modules) ──────────────────────────┐
│  Public pages: login, register, pending, forgot password, auth action handler                      │
│  Portal shells: admin/  teacher/  student/   (hash router + view modules, shared components)       │
│  Exam runner: student/exam.html (focused, distraction-free layout)                                 │
│  Services layer (all Firestore/Auth calls go through here) ─ validators ─ safe DOM rendering       │
└───────────────┬───────────────────────────────────────────────────────────────┬────────────────────┘
                │ Firebase JS SDK (modular, pinned version)                     │
        ┌───────▼────────┐                                         ┌────────────▼────────────┐
        │ Firebase Auth  │   ID token (uid, email, email_verified) │ Cloud Firestore          │
        │ (email/pass)   │────────────────────────────────────────▶│ + Security Rules (the    │
        └────────────────┘                                         │   real authorisation     │
                                                                   │   layer; request.time)   │
                                                                   └──────────────────────────┘
        Netlify (static hosting, HTTPS, security headers via _headers, deploys from GitHub `main`)
```

### 3.2 Key design decisions

1. **No backend server.** Everything that must be trusted is enforced by Security Rules. The browser is treated as untrusted; client-side checks are for usability only.
2. **Multi-page shell plus per-portal hash router.** Each portal (`/admin/`, `/teacher/`, `/student/`) is one HTML shell. Views (`#/users/students`, `#/exams/manage`, and so on) are ES modules loaded on demand. This keeps navigation fast, keeps the sidebar consistent and avoids a framework.
3. **Services layer.** Views never call Firestore directly. They call `services/*.js` (for example `examService.publish()`), so each data rule lives in one place and is testable.
4. **Safe rendering.** All user-supplied text is rendered with `textContent` or a small `h()` element helper. `innerHTML` is never used with data.
5. **Firebase SDK loading.** The pinned modular SDK is loaded as ES modules from Google's CDN (`www.gstatic.com/firebasejs/<version>/…`). This is part of Firebase, not a new technology. If you prefer no third-party CDN at runtime, the same files can be vendored into `public/vendor/firebase/` (decision D10).
6. **Fonts and icons self-hosted.** Inter is self-hosted as WOFF2 (SIL Open Font License) with an Arial fallback. Icons are one hand-built inline SVG sprite, so the style stays consistent and nothing is fetched from third parties.
7. **Offline tolerance.** Firestore's persistent local cache plus a `localStorage` answer journal let an exam continue through short connection drops and recover after a reload.

### 3.3 Roles and portals

| Role | Entry | Can do (summary) |
|---|---|---|
| Administrator | `/admin/` | Everything school-wide: users, academics, exam approval/scheduling, result approval/publication, reports, audit logs, settings |
| Teacher | `/teacher/` | Only their assigned classes/subjects: question bank, exams, marking, results submitted for approval |
| Student | `/student/` | Only exams assigned to their class, their own attempts and their own **published** results |

---

## 4. Project folder structure

```
online-examination-system/
├── public/                         # Netlify publish directory (everything served)
│   ├── index.html                  # Login
│   ├── register.html               # Account request
│   ├── pending.html                # Pending approval / suspended / rejected status
│   ├── forgot-password.html
│   ├── auth-action.html            # Handles password-reset and email-verification links
│   ├── 404.html
│   ├── admin/index.html            # Admin portal shell
│   ├── teacher/index.html          # Teacher portal shell
│   ├── student/index.html          # Student portal shell
│   ├── student/exam.html           # Exam runner
│   ├── assets/
│   │   ├── css/  (tokens.css, base.css, layout.css, components.css, utilities.css, print.css)
│   │   ├── fonts/  (Inter WOFF2 + licence)
│   │   ├── icons/  (sprite.svg)
│   │   └── img/    (logo, empty-state illustrations — simple, original)
│   ├── js/
│   │   ├── config/firebase-config.js     # Public web config (not a secret, see 9.3)
│   │   ├── core/        # firebase.js, auth-guard.js, router.js, dom.js (safe h()),
│   │   │                # validate.js, format.js, server-time.js, audit.js, errors.js
│   │   ├── components/  # sidebar, topbar, data-table, pagination, search-filter,
│   │   │                # modal, confirm-dialog, toast, form-field, states, stat-card, chart (SVG)
│   │   ├── pages/       # scripts for standalone pages (login, register, …)
│   │   ├── services/    # users, students, academics, questions, media, exams,
│   │   │                # attempts, marking, results, grading, notifications,
│   │   │                # reports, settings, export
│   │   ├── portals/
│   │   │   ├── admin/   (nav.js + views/*.js)
│   │   │   ├── teacher/ (nav.js + views/*.js)
│   │   │   └── student/ (nav.js + views/*.js)
│   │   └── exam/        # runner.js, question-renderers/*.js, autosave.js, recovery.js
│   ├── _headers                    # CSP and security headers
│   └── _redirects
├── firestore.rules                 # Security Rules (source of truth)
├── firestore.indexes.json          # Composite indexes
├── firebase.json                   # Emulator + rules/index deploy config (no hosting)
├── .firebaserc.example             # Project alias template (real file ignored)
├── netlify.toml                    # Publish dir = public, no build command
├── package.json                    # DEV-ONLY tooling (tests, emulator); nothing shipped
├── tests/
│   ├── rules/        # Security Rules unit tests against the emulator
│   ├── unit/         # Validators, marking engine, grade calculation
│   ├── e2e/          # Playwright browser tests against emulator + local server
│   └── helpers/      # Shared test utilities
├── scripts/          # Fictional demo-data seeding against the EMULATOR only
├── docs/             # Academic technical documentation (Phase 14), test reports, screenshots
├── .gitignore
├── README.md
└── PROJECT_PLAN.md
```

---

## 5. Firestore database design

> **As built:** the implemented model and rules are documented in [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md), which supersedes this section where they differ (§4 of that document lists every change).

### 5.1 Review of the proposed collections

| Proposed | Decision | Reason |
|---|---|---|
| Users | **Keep** `users/{uid}` | Auth-linked identity, role, status |
| Schools | **Replace** with `settings/school` doc | The system serves one school (decision D1). A collection adds a `schoolId` to every doc and every rule for no benefit |
| Students | **Keep** `students/{studentId}` | Stable student record (admission no., class, guardian) independent of the Auth account, so a student can be re-linked to a new login (Section 6.4) |
| Teachers | **Merge into** `users/{uid}` | Teachers always have their own login; a separate profile duplicates data |
| Classes | **Keep** `classes/{classId}` | |
| Subjects | **Keep** `subjects/{subjectId}` | |
| Academic years + terms | **Keep both**, small | `academicYears/{yearId}`, `terms/{termId}`; the current year/term is stored in `settings/system` |
| Student enrolments | **Keep** `enrolments/{yearId_studentId}` | History of class per year; current class is also denormalised on `students` and `users` for cheap rule checks |
| Teacher assignments | **Keep** `teachingAssignments/{yearId_uid_classId_subjectId}` | Deterministic ID prevents duplicates |
| Questions | **Keep** `questions/{questionId}` | Question bank (teacher/admin only, so it may hold the correct answer) |
| Private answer keys | **Keep** `answerKeys/{examId}` | Compiled when an exam is finalised; never readable by students before release |
| Examinations | **Split** `exams/{examId}` (metadata) + `examPapers/{examId}` (questions without answers) | Students can see exam metadata in lists without downloading the paper; the paper is only readable during their attempt |
| Examination assignments | **Merge into** `exams` (`classId` + optional `studentIds`) | An exam targets one class (optionally a subset). A separate collection would cost one write per student |
| Examination attempts | **Keep** `attempts/{examId_studentId}` | Deterministic ID = one attempt per student per exam |
| Student answers | **Merge into** `attempts` (`answers` map) | One document per attempt: fewer reads/writes, atomic submission |
| Results | **Keep** `results/{examId_studentId}` | Marks, written only by teacher/admin |
| Grading schemes | **Keep** `gradingSchemes/{schemeId}` | |
| Notifications | **Keep** `notifications/{id}` (also serves announcements) | Audience field: all / role / class / single user |
| Audit logs | **Keep** `auditLogs/{id}` | Append-only |
| System settings | **Keep** `settings/{school|system}` | |
| *(new)* Media | **Add** `media/{mediaId}` | Compressed images for image-based questions (no Cloud Storage) |
| *(new)* Counters | **Add** `stats/dashboard` (optional) | Only if aggregation queries prove too costly; otherwise not created |

**Final collections (18):** `users`, `students`, `classes`, `subjects`, `academicYears`, `terms`, `enrolments`, `teachingAssignments`, `questions`, `media`, `exams`, `examPapers`, `answerKeys`, `attempts`, `results`, `gradingSchemes`, `notifications`, `auditLogs`, `settings`.

### 5.2 Document structures

Types: `ts` = Firestore timestamp; `ref` = document ID string. All docs carry `createdAt` and `updatedAt` (set to `request.time`, enforced by rules) and `createdBy`/`updatedBy` (uid) where meaningful.

**`users/{uid}`**
```
displayName: string(2–80)       email: string          searchName: string (lowercase)
requestedRole: 'teacher'|'student'                       # what the user asked for
role: null|'admin'|'teacher'|'student'                   # only an admin can set
status: 'pending'|'active'|'suspended'|'rejected'|'disabled'
studentId: ref|null             classId: ref|null        # students only (denormalised)
phone: string|null              staffNo: string|null     # teachers
mustChangePassword: bool        lastLoginAt: ts
approvedBy, approvedAt, statusReason
```

**`students/{studentId}`** (admission number based ID, for example `BS-2026-0001`)
```
firstName, lastName, otherNames, searchName, gender: 'M'|'F', dateOfBirth: string(YYYY-MM-DD)
admissionNo, currentClassId: ref, currentYearId: ref, authUid: ref|null
guardianName, guardianPhone (optional; fictional in development)
status: 'active'|'inactive'|'graduated'|'transferred'
```

**`classes/{classId}`** — `name` ("Basic 4 A"), `level: 1–9`, `stage: 'lower_primary'|'upper_primary'|'jhs'`, `classTeacherUid`, `yearId`, `active`
**`subjects/{subjectId}`** — `name`, `code`, `levels: [1..9]`, `active`
**`academicYears/{yearId}`** — `label` ("2026/2027"), `startDate`, `endDate`, `status: 'upcoming'|'current'|'closed'`
**`terms/{termId}`** — `yearId`, `name` ("Term 1"), `startDate`, `endDate`, `status`
**`enrolments/{yearId_studentId}`** — `yearId`, `studentId`, `classId`, `enrolledAt`, `status`
**`teachingAssignments/{yearId_uid_classId_subjectId}`** — `yearId`, `teacherUid`, `classId`, `subjectId`, `active`

**`questions/{questionId}`**
```
ownerUid, subjectId, level: 1–9, topic, difficulty: 'easy'|'medium'|'hard'
type: 'mcq'|'true_false'|'multi_response'|'fill_blank'|'matching'|'short_answer'|'theory'
stem: string(≤2000)              mediaId: ref|null          # image-based = any type + image
options: [{id, text, mediaId?}]  pairs: [{leftId, left, rightId, right}]   # by type
correct: (type-dependent)        acceptedAnswers: [string]  caseSensitive: bool
marks: number(0.5–100)           markingGuide: string       partialCredit: bool
status: 'draft'|'ready'|'archived'
```

**`media/{mediaId}`** — `ownerUid`, `dataUrl` (re-encoded JPEG/WebP, ≤ ~200 KB), `width`, `height`, `alt` (required, for accessibility), `bytes`

**`exams/{examId}`**
```
title, instructions, subjectId, classId, yearId, termId, ownerUid
type: 'class_test'|'mid_term'|'end_of_term'|'practice'
studentIds: [ref]|null           # optional subset of the class
durationMinutes: 5–240           startsAt: ts   endsAt: ts   # window, set by admin
totalMarks, questionCount, shuffleQuestions: bool, shuffleOptions: bool
gradingSchemeId
status: 'draft'|'submitted'|'approved'|'scheduled'|'live'*|'closed'|'archived'|'rejected'
resultStatus: 'none'|'marking'|'submitted'|'approved'|'published'|'returned'
answersReleased: bool            reviewNote, approvedBy, approvedAt
```
*`live` is derived from `scheduled` + `startsAt ≤ now < endsAt`; it's not stored, so no extra writes are needed.

**`examPapers/{examId}`** — `questions: [{qid, type, stem, mediaId, options, leftItems, rightItems, marks}]` with **no** `correct` fields; max size well below 1 MiB because images are referenced, not embedded.

**`answerKeys/{examId}`** — `keys: {qid: {correct, acceptedAnswers, caseSensitive, partialCredit, markingGuide}}`

**`attempts/{examId_studentId}`**
```
examId, studentId, uid, classId
status: 'in_progress'|'submitted'|'timed_out'
startedAt: ts (== request.time)  deadlineAt: ts (min(start+duration, exam.endsAt))
answers: {qid: value}            flagged: [qid]       questionOrder: [qid]
lastSavedAt: ts (== request.time)  saveCount: int     submittedAt: ts|null
clientInfo: {ua, tz}             focusLossCount: int   # informational only
```

**`results/{examId_studentId}`**
```
examId, studentId, classId, subjectId, termId
perQuestion: {qid: {awarded, max, auto: bool, comment}}
autoScore, manualScore, totalScore, maxScore, percentage, grade, remark
markedBy, markedAt, status: 'draft'|'final'
```

**`gradingSchemes/{schemeId}`** — `name`, `appliesTo: {levels:[..]}`, `bands: [{min, max, grade, remark}]` (validated: contiguous, 0–100, non-overlapping)

**`notifications/{id}`** — `title`, `body`, `audience: {type:'all'|'role'|'class'|'user', value}`, `kind: 'announcement'|'system'`, `createdBy`, `createdAt`, `expiresAt`

**`auditLogs/{id}`** — `actorUid`, `actorRole`, `action` (for example `user.approve`, `exam.publish`, `result.publish`), `targetType`, `targetId`, `summary`, `at` (== request.time). No PII beyond IDs.

**`settings/school`** — `name`, `motto`, `address`, `district`, `region`, `phone`, `email`, `logoMediaId`
**`settings/system`** — `currentYearId`, `currentTermId`, `allowSelfRegistration: bool`, `examGraceSeconds` (default 60), `autosaveSeconds`, `maintenanceMode: bool`, `bootstrapLocked: bool`

### 5.3 Relationships

```
users(uid) 1─0..1 students(studentId)   [users.studentId ↔ students.authUid]
classes 1─* enrolments *─1 students         academicYears 1─* terms
teachingAssignments: users(teacher) × classes × subjects × academicYears
questions *─1 users(owner), *─1 subjects, 0..1─1 media
exams *─1 classes, *─1 subjects, *─1 terms, 1─1 examPapers, 1─1 answerKeys
attempts: exams × students (exactly one)       results: exams × students (exactly one)
results → gradingSchemes (via exam)            auditLogs → any (targetType/targetId)
```

### 5.4 Validation rules (enforced in both the UI and Security Rules)

- **Field allow-lists.** Every `create`/`update` checks `keys().hasOnly([...])` and, for updates, `diff().affectedKeys().hasOnly([...])` per role.
- **Types and lengths.** Strings have min/max lengths; numbers have ranges; enums are checked against fixed lists.
- **Server timestamps.** `createdAt`, `updatedAt`, `startedAt`, `lastSavedAt`, `submittedAt` and audit `at` must equal `request.time`.
- **Immutable fields.** For example `ownerUid`, `examId`, `studentId` and `role` (except when changed by an admin).
- **Status transitions.** Only defined transitions are allowed (for example exam `draft → submitted` by the owner, `submitted → approved|rejected` by an admin).
- **Cross-document checks.** Uses `get()`/`exists()` (for example a teacher may create an exam only for a class/subject in their `teachingAssignments`).

### 5.5 Indexes (`firestore.indexes.json`)

| Collection | Fields | Used by |
|---|---|---|
| users | role ASC, status ASC, searchName ASC | user tables, approvals |
| students | currentClassId ASC, searchName ASC | class lists |
| teachingAssignments | teacherUid ASC, yearId ASC | teacher dashboard |
| questions | ownerUid ASC, subjectId ASC, createdAt DESC | question bank |
| questions | subjectId ASC, level ASC, status ASC | bank filtering |
| exams | classId ASC, status ASC, startsAt ASC | student lists |
| exams | ownerUid ASC, status ASC, updatedAt DESC | teacher exams |
| exams | status ASC, startsAt ASC | admin schedule, live monitoring |
| attempts | examId ASC, status ASC | marking, monitoring |
| attempts | studentId ASC, startedAt DESC | student history |
| results | studentId ASC, termId ASC | student results |
| results | examId ASC, totalScore DESC | class ranking/analysis |
| notifications | audience.type ASC, audience.value ASC, createdAt DESC | dashboards |
| auditLogs | targetType ASC, at DESC | audit filtering |

Single-field indexes (for example `auditLogs.at`) are automatic. Unused automatic indexes on large map fields (`attempts.answers`, `examPapers.questions`, `answerKeys.keys`, `media.dataUrl`) will be **exempted** to save storage and write cost.

### 5.6 Access permissions (summary matrix)

R = read, C = create, U = update, D = delete. "Own" = their own document. "Assigned" = linked through `teachingAssignments`.

| Collection | Admin | Teacher | Student | Unauthenticated |
|---|---|---|---|---|
| users | R/U all (not own role) | R own + students in assigned classes (limited) ; U own profile fields | R/U own profile fields | C own doc only (pending, no role) |
| students | CRUD | R assigned classes | R own | — |
| classes, subjects, years, terms | CRUD | R | R (own class only for classes) | — |
| enrolments, teachingAssignments | CRUD | R own/assigned | R own | — |
| questions | R all, U/D any | CRUD own; R same subject | — | — |
| media | R/C/D | R; C/D own | R only if referenced by a paper they can read* | — |
| exams | R all; approve/schedule/close | C/U own in draft/rejected; R own | R assigned & scheduled (metadata only) | — |
| examPapers | R/U | C/U own before approval; R own | R **only** with own in-progress attempt (or after release) | — |
| answerKeys | R/U | C/U/R own exams | R only if `answersReleased` and results published | — |
| attempts | R; close timed-out | R for own exams; close timed-out | C own (in window); U own while in progress & before deadline | — |
| results | R; approve/publish; correct with audit | C/U own exams while `resultStatus` ∈ {marking, returned} | R own when exam `resultStatus == published` | — |
| gradingSchemes | CRUD | R | R | — |
| notifications | CRUD | C/R for assigned classes | R matching audience | — |
| auditLogs | R | C (self as actor) | C (self as actor, limited actions) | — |
| settings | R/U | R | R `school` only | R `school` (name/logo on login page) |

*Media read rules for students: images are copied into the paper's `mediaIds` list, and the rule checks `mediaId in get(examPapers/…).mediaIds` with an in-progress attempt. If that check exceeds rule limits in practice, media will be readable by any active signed-in user. That is acceptable because images contain no answers; teachers must not put answers in images.

---

## 6. Authentication and authorisation strategy

### 6.1 Account lifecycle

```
Register/request ──▶ users/{uid} {status:'pending', role:null, requestedRole}
       │                      │
       │ verification email   ▼
       ▼               Admin reviews ──▶ approve: role := requestedRole (teacher|student), status 'active'
  pending.html                         └▶ reject: status 'rejected'
                                 active ⇄ suspended (admin) ; disabled (re-provisioned/left)
```

- **Login** → reads `users/{uid}` → redirects by `role` + `status`: `active` admin → `/admin/`, teacher → `/teacher/`, student → `/student/`; `pending`/`suspended`/`rejected` → `pending.html` with the right message.
- **Auth guard** on every portal page: no user → login. Wrong role → their own portal. Non-active status → `pending.html`. This guard is cosmetic; **the rules are the real enforcement**.
- **Forgot password / reset**: `sendPasswordResetEmail`. The link opens `auth-action.html` (custom action URL configured in the Firebase console), which calls `verifyPasswordResetCode` + `confirmPasswordReset`. The same page handles email verification links.
- **Registration confirmation**: the success screen and a verification email (`sendEmailVerification`).
- **Secure logout**: `signOut()`, clears the in-memory state and the local exam journal for *submitted* attempts, and replaces history so Back does not show protected views. Optional inactivity auto-logout (30 min; not during an exam).
- **Validation**: email format, display name, password policy (min 8 chars with letters and numbers; configurable in the Firebase console password policy as well), confirmation match. Inline error messages are linked with `aria-describedby`.

### 6.2 Role protection (no self-promotion)

- Custom claims need the Admin SDK (server), which isn't available. **Roles live in `users/{uid}.role`**, and every rule resolves the caller's role with `get(/databases/$(db)/documents/users/$(request.auth.uid))`, wrapped in helper functions (`isAdmin()`, `isActiveTeacher()`, `isActiveStudent()`).
- On create, a user may only write their own doc with `role == null`, `status == 'pending'` and `requestedRole in ['teacher','student']`.
- On update by self, `role`, `status`, `studentId`, `classId` and approval fields are excluded from `affectedKeys()`.
- Only an active admin may change `role`/`status`, may not change **their own** role or status (prevents accidental lock-out), and must write an audit log in the **same batch**. Rules check this with `existsAfter(/auditLogs/<id>)`.

### 6.3 Secure initial administrator setup

There is no server, so the first admin must be created through a channel only the project owner controls: **the Firebase console**.

1. The owner registers normally on the deployed site (gets `status: 'pending'`).
2. In the Firebase console → Firestore, the owner edits **their own** `users/{uid}` doc: `role: 'admin'`, `status: 'active'`. The console bypasses rules, and only project members can use it.
3. On first admin login, a **setup wizard** creates `settings/school`, `settings/system` (with `bootstrapLocked: true`) and the default grading scheme, and writes an audit entry.
4. All further admins are approved inside the app by an existing admin.

There is no "first user becomes admin" logic, so a race to sign up first cannot be exploited.

### 6.4 Student accounts (age-appropriate)

Younger pupils (Basic 1–6) often have no email address. Proposed approach (decision D2):

- **Admin or class teacher creates student logins** from the student record, using a username such as `bs-2026-0001` mapped to an internal address `bs-2026-0001@students.bsems.invalid`. The `.invalid` domain is reserved and never receives mail. A temporary password is shown once, and `mustChangePassword` is set.
- Creating accounts without logging the admin out uses a **secondary Firebase app instance** in the browser, which is supported by the SDK.
- **Password reset for username accounts**: no email can be sent, and an admin cannot set another user's password without a server. The admin uses **"Re-provision login"**: it creates a new Auth account, re-links `students/{id}.authUid`, and sets the old `users/{oldUid}.status = 'disabled'` (rules then block it). Because history is keyed by `studentId`, not `uid`, no results are lost.
- Students with a real email (for example older JHS pupils, or through a guardian) can use the normal email reset.
- Self-registration as a student remains available as a *request* for approval (requirement 5), linked to a student record by the admin on approval.

### 6.5 Suspension

An admin sets `status: 'suspended'`. Rules deny all data access for non-active users at once. The Auth account itself cannot be disabled without the Admin SDK, so the user can still sign in but sees only the suspension page and can read or write nothing. This is documented as a limitation.

---

## 7. Examination and marking strategy

### 7.1 Exam lifecycle

```
Teacher: draft ──(submit for scheduling, proposes window)──▶ submitted
Admin:   submitted ──approve + set startsAt/endsAt──▶ scheduled   |  ──reject (note)──▶ rejected ──▶ draft
         scheduled (live while startsAt ≤ now < endsAt) ──▶ closed ──▶ archived
On submit, the teacher's browser compiles examPapers/{id} (no answers) + answerKeys/{id} in one batch.
After approval, papers/keys are locked against teacher edits (rules).
```

### 7.2 Taking an exam (trusted-time design)

1. **Start.** The student opens an exam they're assigned to (class match + optional `studentIds`). The client creates `attempts/{examId_studentId}`. Rules require:
   - the exam is `scheduled` and `startsAt ≤ request.time < endsAt`
   - the doc does not exist yet → **duplicate attempts are impossible**
   - `startedAt == request.time`
   - `deadlineAt` equals the smaller of `request.time + duration.value(durationMinutes,'m')` and `endsAt`
2. **Paper.** The student can now read `examPapers/{examId}` (rule: own attempt exists and is `in_progress`). No correct answers are present in that document.
3. **Timer.** Countdown to `deadlineAt` uses a server-time offset (measured from a server-timestamp round-trip), so changing the device clock does not help.
4. **Navigation.** A question palette shows answered, unanswered, flagged and current states. Previous/next and jump-to work, with keyboard shortcuts. There's a review screen before submission listing unanswered and flagged questions.
5. **Autosave.** Every answer change goes immediately to a `localStorage` journal. Firestore receives a debounced save (default every 10–15 s and on question change). Rules permit an answer update only while `status == 'in_progress'` and `request.time ≤ deadlineAt + grace` (grace default 60 s for in-flight saves). `lastSavedAt == request.time`. A "Saved / Saving / Offline — answers kept on this device" indicator is shown.
6. **Interruption and recovery.** Firestore's local cache queues writes while offline. On reload or reconnection, the runner merges the journal with the server copy (the newer `saveCount` wins), resumes at the last question and recomputes remaining time from `deadlineAt`. If the deadline passes while offline, saves that arrive late are rejected by the rules. The UI tells the student, and the last accepted server copy counts.
7. **Submit.** A confirmation dialog shows the counts of unanswered and flagged questions. The client sets `status: 'submitted'`, `submittedAt == request.time` and the final answers. Rules: allowed only from `in_progress`, before `deadlineAt + grace`. Afterwards the doc is **immutable to the student** → duplicate submission is prevented. A confirmation screen shows the submission time and a reference number.
8. **Time-out.** Students who never press Submit: when the teacher or admin opens marking or monitoring, attempts past `deadlineAt + grace` are closed as `timed_out` using the last saved answers (rules allow only that status change, only after the deadline).
9. **Integrity signals (informational).** Tab or focus loss is counted and shown to the teacher. It's **not** enforcement, because browsers can't be locked down.

### 7.3 Marking (no student-side authoritative marking)

Cloud Functions are unavailable on Spark, so **objective marking runs in the teacher's (or admin's) browser**, which is authorised to read answer keys:

1. The teacher opens *Student submissions* → *Auto-mark objective questions*. The marking engine (`services/marking.js`, unit-tested) reads `answerKeys/{examId}` and the submitted attempts, then computes marks:
   - MCQ / true-false: exact match
   - multiple response: all-or-nothing, or partial credit (correct − incorrect, floor 0) if enabled
   - matching: per-pair credit
   - fill in the blank: normalised (trim, collapse spaces, optional case-insensitive) against `acceptedAnswers`
   - short answer: *suggested* match against accepted answers, always shown for teacher confirmation
   - theory: manual only, with the marking guide displayed
2. **Manual marking screen**: per-student, per-question awards with comments, keyboard-friendly and with a progress indicator.
3. The teacher saves `results/{examId_studentId}` (rules: teacher owns the exam, `resultStatus ∈ {marking, returned}`, each `awarded ≤ max`, `totalScore ≤ exam.totalMarks`, student-side writes impossible).
4. The teacher **submits results for approval** → `resultStatus: 'submitted'`, which locks teacher edits.
5. The admin **approves** (or **returns** with a note) → then **publishes** → `resultStatus: 'published'`. Students can read their own result only now. All of these steps produce audit entries.
6. **Correct answers to students** are visible only if the admin sets `answersReleased` after publication.

Students therefore never receive answer keys before release, and no score is computed in student JavaScript. **Residual risk:** an approved teacher could enter wrong marks. That is mitigated by admin approval, per-question audit, and the lock after submission.

### 7.4 Question types — rendering and data

| Type | Student input | Auto-mark |
|---|---|---|
| Multiple choice | radio group | yes |
| True/False | two radios | yes |
| Multiple response | checkboxes | yes (optional partial) |
| Fill in the blank | text input(s) per `___` blank | yes (normalised) |
| Matching | select per left item (accessible, no drag required; drag optional) | yes (per pair) |
| Short answer | single-line text | suggested only; teacher confirms |
| Theory | textarea with character count | manual |
| Image-based | any of the above with an image (required alt text, tap to enlarge) | per base type |

### 7.5 Live monitoring

The admin's or teacher's live view listens to `attempts where examId == X` and shows started, in progress, submitted and not-started counts, last save time and focus-loss counts. To save reads, the listener is active only while the page is open, and a "pause live updates" toggle is provided.

### 7.6 Image-based questions without Cloud Storage

- Images are chosen in the browser, **re-encoded via `<canvas>`** (strips metadata and any embedded payloads, max 1024 px, WebP/JPEG, target ≤ 200 KB), and saved as a data URL in `media/{mediaId}`, which is well under Firestore's 1 MiB document limit.
- Only `image/png|jpeg|webp` inputs are accepted. SVG is rejected (XSS risk). Alt text is required.
- Storage budget: 1 GiB ÷ ~150 KB ≈ 6,000 images, which is ample for a demonstration.

---

## 8. Free-tier compatibility

Quota figures are as published by Google and Netlify at the time of writing. They will be re-checked against the current pages in Phase 2, and we will stay well inside them.

| Service | Relevant free allowance | Expected BSEMS usage (demo: 1 school, ≤ 300 students, ≤ 20 teachers) |
|---|---|---|
| Firestore (Spark) | 50,000 reads/day, 20,000 writes/day, 20,000 deletes/day, 1 GiB stored | One 40-student exam with 30 questions: about 40 × (~60 saves) ≈ 2,400 writes; reads ≈ 40 × ~10 plus monitoring ≈ 3,000. Typical admin browsing: paginated 20 rows per page |
| Rules `get()`/`exists()` | Each dependent document lookup counts as a read | Helper functions reuse the same lookups (cached per request); we keep ≤ 4 lookups per rule path, well under the 10/20 limits |
| Firebase Auth (Spark) | Email/password sign-in with no cost for this scale; email sending is rate-limited | Verification and reset emails only; username-based student accounts send none |
| Netlify (Free) | Free subdomain + HTTPS, deploys from GitHub; monthly bandwidth/build allowance on the free plan | Static site, no build command → negligible build usage; small assets (no frameworks) |
| GitHub (Free) | Private or public repo, unlimited for this use | Source only; no Actions needed (tests run in Claude Code sessions) |

**Cost-saving measures:**
- Cursor pagination (`limit(20)` + `startAfter`)
- `getCountFromServer()` aggregation for dashboard totals instead of reading whole collections
- Debounced autosave
- Answers stored in one attempt document
- Result visibility controlled by one exam field (publishing costs 1 write, not N)
- Listeners only on monitoring pages
- Firestore persistent cache
- Index exemptions for large maps
- A **free-tier usage panel** in Admin → Settings with guidance

There is no billing account. Spark has no paid overage: if a quota is reached, Firestore refuses further requests until the daily reset (midnight Pacific time). The UI shows a clear error state. This is a **demonstration limitation**, not a cost risk.

---

## 9. Security risks and practical limitations

### 9.1 Threats and controls

| # | Risk | Control |
|---|---|---|
| S1 | User grants themselves admin/teacher role | Rules: role is null on create; self-updates cannot touch `role`/`status` |
| S2 | Student reads answer keys / marking guides | Keys only in `answerKeys` and `questions`; students denied; papers contain no `correct` fields |
| S3 | Student reads another student's results or attempts | Rules compare `studentId` with `get(users/uid).studentId` |
| S4 | Score tampering | Students can't write `results`; teachers only while unlocked; admin corrections require an audit entry in the same batch (`existsAfter`) |
| S5 | Submitting after deadline / changing clock | `request.time` checks against `deadlineAt` stored at server time |
| S6 | Multiple attempts / resubmission | Deterministic attempt ID; create-only-if-absent; immutable after submit |
| S7 | Viewing paper before the window | Paper readable only with a valid in-progress attempt, which can only be created inside the window |
| S8 | XSS through names, questions, announcements | No `innerHTML` with data; strict CSP via `_headers` (`script-src 'self' https://www.gstatic.com`, no inline scripts, `object-src 'none'`, `frame-ancestors 'none'`); SVG uploads refused; images re-encoded |
| S9 | Clickjacking / MIME sniffing / referrer leaks | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` |
| S10 | Suspended user keeps acting | Every rule requires `status == 'active'` |
| S11 | Mass data scraping by a signed-in user | List queries constrained by rules (for example teachers can only list students where `currentClassId in` their assigned classes) |
| S12 | Audit log forgery or deletion | Create-only, `actorUid == request.auth.uid`, `at == request.time`, no update/delete for anyone |
| S13 | Credential leakage in Git | `.gitignore` for `.env*`, `.firebaserc`, service account JSON, emulator data, `node_modules`; no service accounts are used at all |
| S14 | Real student data in development | Only fictional seed data, created against the **emulator** |
| S15 | Brute-force login | Firebase Auth's built-in throttling; generic error messages ("Incorrect email or password") |
| S16 | API key abuse | Firebase web keys are identifiers, not secrets; protection comes from rules. Optionally restrict the key to the Netlify domain in Google Cloud console (free) |

### 9.2 Practical limitations (to be stated in the documentation)

1. No trusted server: objective marking is triggered by a teacher, not instantaneous on submission.
2. Suspended or re-provisioned users can still authenticate (they just can't access data); the Auth account cannot be disabled or deleted by the admin from the browser. The project owner can do it in the Firebase console.
3. Admins cannot reset another user's password; username-based students use re-provisioning (6.4).
4. Audit logging is enforced (`existsAfter`) for critical actions only (role/status changes, exam approval/scheduling, result approval/publication/correction, settings). Routine actions are logged by the client on a best-effort basis.
5. Browser-based exams cannot prevent cheating with another device or another person; focus-loss counts are only indicators.
6. Search is prefix-based (for example surname starts with "Ase…"), not fuzzy.
7. There are no automated backups; the admin uses manual JSON export and restore (restore limited to settings/academic/question data with validation, not overwriting attempts/results).
8. Daily quotas cap the demo size (Section 8).
9. Downloadable reports are CSV plus print-optimised pages (browser "Save as PDF"); no PDF library unless approved.
10. Email delivery for verification and reset depends on Firebase's default sender and may land in spam.

### 9.3 About the Firebase web configuration

`firebase-config.js` (apiKey, authDomain, projectId and so on) is **public by design**: every browser downloads it. It will be committed so Netlify can serve it without a build step. **No private credentials** (service-account keys, CI tokens, passwords) will ever be committed, requested in chat, or used.

---

## 10. Conflicting or missing requirements (decisions needed)

Each item has a **recommended default**. Approving the plan as-is accepts all the defaults.

| ID | Issue | Recommendation |
|---|---|---|
| **D1** | "Schools" collection vs one school deployment | Single-school system; school details in `settings/school`. Multi-school is out of scope |
| **D2** | Young pupils without email; admin cannot reset passwords without a server | Username-based student logins created by admin/teacher, with re-provisioning for resets (6.4); email logins for teachers and admins |
| **D3** | "Automatic marking" vs no free trusted backend | Teacher-triggered auto-marking in the teacher's browser + manual marking + admin approval (7.3) |
| **D4** | Image questions vs Storage requiring Blaze | Compressed images stored in Firestore `media` (7.6) |
| **D5** | "Account suspension" vs no Admin SDK | Rules-enforced suspension (6.5) |
| **D6** | Grading scheme content not specified | Configurable schemes. Seed two fictional *example* schemes (Basic 1–6 and JHS 1–3 bands) for you to edit to match your school or GES guidance. Please confirm or supply the official bands |
| **D7** | Downloadable report format | CSV + printable/PDF-via-browser pages |
| **D8** | Data recovery without managed backups | Manual JSON export (all collections the admin can read) + validated import for non-exam data |
| **D9** | Testing tools not in the approved stack | **Dev-only** Node tooling, never shipped to users: `firebase-tools` (Emulator Suite + rules/index deploy), `@firebase/rules-unit-testing`, Playwright (already installed). **Needs your approval** |
| **D10** | Firebase SDK source | Load the pinned SDK from Google's CDN (gstatic). Alternative: vendor the files into the repo |
| **D11** | Phase order: Student portal (8) before Exam engine (9) | Phase 8 builds the student portal (dashboards, lists, results, profile) with "Take exam" wired up in Phase 9. No requirement change |
| **D12** | Who may post announcements | Admins (school-wide/role/class) and teachers (their assigned classes only) |
| **D13** | Student self-registration for children | Kept as an *account request* needing admin approval and linking to a student record; admin-created accounts are the primary route |
| **D14** | Interface language | English throughout, short sentences and large touch targets in the student portal (especially Basic 1–3) |
| **D15** | Data protection | Collect minimum PII (no photos, no national IDs); fictional data only during development; reference Ghana's Data Protection Act, 2012 (Act 843) in the documentation |
| **D16** | Firestore location | Chosen once by you at database creation and cannot be changed. Pick the nearest available region offered in the console (for example an Africa region if listed, otherwise `europe-west1`) |

---

## 11. UI/UX design system

- **Colours.** Primary `#013328` (deep green) and secondary `#FFFFFF`. Supporting neutrals: a grey scale derived for borders, text and surfaces. Semantic colours (success, warning, error, info) are chosen with **WCAG AA contrast** against white and used sparingly. No gradients.
- **Typography.** `Inter, Arial, sans-serif`. Scale 12/14/16/20/24/30 px. Student portal base size 18 px for Basic 1–6.
- **Shape and density.** Border radius 4 px (6 px for dialogs). 1 px borders rather than heavy shadows. Compact cards and an 8 px spacing grid. Motion is limited to 150 ms opacity/position transitions and respects `prefers-reduced-motion`.
- **Layout.**
  - Desktop: fixed sidebar (240 px), collapsible to an icon rail (64 px).
  - Tablet: icon rail by default.
  - Mobile: off-canvas drawer with a top bar.
- **Navigation (consistent across portals, expandable groups):**

| Admin | Teacher | Student |
|---|---|---|
| Dashboard | Dashboard | Dashboard |
| Users ▸ Students · Teachers · Account approvals | Academics ▸ My classes · My subjects · Student records | Examinations ▸ Available · Upcoming · History |
| Academics ▸ Classes · Subjects · Academic years · Terms · Enrolments · Teacher assignments | Examinations ▸ Question bank · Create exam · Manage exams · Scheduling requests · Submissions & marking | Results ▸ Published results · Subject performance · Summary |
| Examinations ▸ Manage · Approvals · Schedule · Live monitoring · History | Results ▸ Class results · Performance analysis · Submit for approval | Announcements |
| Results ▸ Approvals · Grading schemes · Publication | Settings ▸ Profile · Password | Settings ▸ Profile · Password |
| Reports ▸ Student · Class · Examination · Audit logs | | |
| Settings ▸ School · System · Data export/recovery · Profile · Password | | |

- **Components:**
  - data table with sortable headers, search, filters, page size and cursor pagination
  - form fields with inline validation
  - modal and confirmation dialog (focus trap, Esc to close, returns focus)
  - toasts with `aria-live`
  - stat cards and SVG bar/line charts with text alternatives
  - badges for status
  - skeleton loading
  - empty states with a next action
  - error states with retry
- **Accessibility.** Semantic landmarks, skip link, visible focus ring, full keyboard operation (sidebar groups use `aria-expanded`), form labels, 44 px minimum touch targets in the student portal, and target WCAG 2.1 AA.
- **Student exam UI.** One question per screen, large readable text, clear "Question 3 of 20", a big palette, and a plain-language timer with a 5-minute warning. No surprise animations.

---

## 12. Implementation roadmap and acceptance criteria

Each phase ends with a commit to `claude/fervent-hamilton-bdamhf` and a report to you, and **waits for your approval** before the next phase. When a phase is accepted, its work is merged to `main` through a pull request (with your approval), so `main` stays stable.

| Phase | Deliverables | Acceptance criteria |
|---|---|---|
| **1. Architecture & planning** | This document | Plan approved; decisions D1–D16 confirmed or amended |
| **2. Structure & Firebase config** | Folder skeleton, `.gitignore`, `netlify.toml`, `_headers`, `firebase.json`, `package.json` (dev-only), README setup guide, `firebase-config.js` with your public config, emulator scripts | `npm run emulators` starts Auth + Firestore locally; a static server serves `public/`; the page connects to the emulator; no secrets in the repo (checked) |
| **3. Database & security rules** | `firestore.rules`, `firestore.indexes.json`, rules unit tests, emulator seed script with fictional data | Rules tests pass in the emulator for every row of the 5.6 matrix, including the negative cases S1–S7 and S10–S12 (test output recorded); rules deployed to your project by you or with you |
| **4. Shared design system** | CSS tokens/components, icon sprite, layout shell, sidebar, table, forms, dialogs, toasts, states; a hidden `/styleguide.html` | Renders correctly at 360/768/1280 px (Playwright screenshots); keyboard-only walkthrough works; axe accessibility checks report no serious violations; colour contrast AA |
| **5. Authentication** | Login, register, verification, pending, forgot/reset, logout, guards, role redirects, suspension, admin bootstrap wizard | E2E tests against the emulator: register → pending → admin approves → redirected to the correct portal; a suspended user is blocked; self-role-escalation attempt is rejected by rules; reset flow works (emulator email link) |
| **6. Administrator portal** | Dashboard, Users, Academics, exam approval/scheduling/monitoring/history, result approval/publication, grading schemes, reports (CSV/print), audit logs, settings, export/import | Every listed function performs real Firestore operations; search, filter and pagination work; every destructive action confirmed; audit entries created for critical actions |
| **7. Teacher portal** | Dashboard, assigned classes/subjects/students, question bank (all 8 types incl. images), exam builder, preview, scheduling requests, manage exams | A teacher sees only assigned data (verified by rules tests and UI); can create each question type; exam submission compiles paper + key correctly |
| **8. Student portal** | Dashboard, available/upcoming/history lists, announcements, results views, profile/password | A student sees only their class's scheduled exams and their own published results; age-appropriate layout verified on mobile |
| **9. Examination engine** | Exam runner, renderers for all types, palette, flags, review, autosave, recovery, deadline handling, submission + confirmation, live monitoring | Tests: answers survive reload and simulated offline; late save rejected after deadline; second attempt and resubmission rejected; timer correct with a skewed device clock |
| **10. Marking & results** | Auto-marking engine (teacher side), manual marking UI, result submission → approval/return → publication, answer release, performance analysis | Unit tests for every question type's marking incl. partial credit and normalisation; students cannot read results before publication (rules tests); grades match the configured scheme |
| **11. Integration & QA** | Full regression run, fixes, cross-browser checks (Chromium in this environment; Firefox/WebKit via Playwright if installable, otherwise a manual checklist for you), performance check (page weight, Lighthouse if available), QA report in `docs/` | All automated tests pass (with real output saved); known issues listed honestly |
| **12. Netlify deployment** | `main` deployed via Netlify GitHub integration, custom `*.netlify.app` subdomain, HTTPS, headers verified, Firebase authorised domain added | Site loads over HTTPS; CSP shows no violations in console; login works on the live domain |
| **13. Live testing** | Smoke test of all roles on the live site with fictional accounts; quota usage check | Checklist completed with evidence (screenshots/notes); results recorded in `docs/` |
| **14. Academic documentation** | `docs/`: introduction, requirements, architecture, ERD/data model, rules design, security analysis, UI design, testing report, deployment, user guides (admin/teacher/student), limitations, future work | Documents complete and consistent with the delivered system; ready for academic submission |

**Status tracking:** each phase report states *Completed*, *Pending* and *Known issues* separately. No test is reported as passed unless it was actually executed.

---

## 13. Testing strategy

| Level | Tool | Where it runs |
|---|---|---|
| Security Rules unit tests | `@firebase/rules-unit-testing` + Firestore Emulator | This Claude Code environment (Java available) |
| Logic unit tests | Node's built-in `node:test` (no extra framework) | This environment |
| End-to-end and UI | Playwright (pre-installed) against a local static server + Auth/Firestore emulators | This environment\* |
| Responsive/accessibility | Playwright viewports + axe-core (dev-only, approval as part of D9) + manual keyboard pass | This environment |
| Live deployment | Playwright against the `*.netlify.app` URL\*, plus your manual checks on real phones | This environment / you |

\*This environment's network allow-list doesn't include `www.gstatic.com` (Firebase SDK CDN) or `*.netlify.app`. For local E2E tests, the SDK can be served locally from the `firebase` npm package for testing only. For live-site testing, you may need to allow those hosts for this environment, or run the provided checklist yourself (Section 15).

---

## 14. Git and deployment workflow

- **Working branch:** `claude/fervent-hamilton-bdamhf` (the only branch I'm authorised to push to). Commits use descriptive messages (for example `feat(auth): add role-based redirect and pending page`, `test(rules): cover result publication`).
- **`main` stays stable.** It is updated only by merging a reviewed pull request after you approve a phase. Netlify deploys from `main`; Netlify deploy previews can show the branch PR before merge.
- **Never committed:** `.env*`, `.firebaserc`, service-account JSON, emulator exports, `node_modules`, real student data.
- **Netlify:** `netlify.toml` → `publish = "public"`, no build command; `_headers` for security headers; `_redirects` for clean URLs and the 404 page.

---

## 15. Actions requiring the project owner

None of these need billing information or a paid plan.

| When | Action | Why I can't do it |
|---|---|---|
| Now | Approve this plan and decisions **D1–D16** (especially D2, D6, D9) | Your authority |
| Phase 2 | Create a Firebase project on the **Spark** plan (do not upgrade); enable **Email/Password** sign-in; create a **Firestore** database in production mode (choose a location, D16); register a **Web app** and paste its public config into the chat or a file | Needs your Google account |
| Phase 2 | Set the password-reset/verification **action URL** to the Netlify `auth-action.html` (Auth → Templates) — can wait until Phase 12 | Console-only |
| Phase 3 | Deploy rules and indexes: either run `npx firebase-tools deploy --only firestore` on your own computer, or paste `firestore.rules` into the console (indexes via the console links). Please don't paste login tokens into chat | Needs your Firebase login |
| Phase 5 | Promote your own account to admin in the Firestore console (6.3) | Deliberately console-only |
| Phase 12 | In Netlify (Free): "Add new site → Import from GitHub" → pick this repo, branch `main`, publish dir `public`; choose a site name (gives `https://<name>.netlify.app`) | Needs your Netlify/GitHub authorisation |
| Phase 12 | Add `<name>.netlify.app` to Firebase **Auth → Settings → Authorised domains** | Console-only |
| Phase 13 (optional) | Allow `www.gstatic.com` and your `*.netlify.app` host for this cloud environment, or run the live checklist yourself | Environment network policy |
| Any phase | Approve merging each phase's pull request into `main` | Keeps `main` under your control |

---

*End of Phase 1 plan.*
