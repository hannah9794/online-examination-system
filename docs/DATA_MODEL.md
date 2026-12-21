# BSEMS — Firestore Data Model and Security Rules (as built, Phase 3)

This document describes the database **as implemented** in `firestore.rules` and `firestore.indexes.json`. Where it differs from `PROJECT_PLAN.md` §5, this document is authoritative. Those differences are listed in [§4](#4-changes-from-the-approved-plan).

## 1. Collections

All timestamps written by the app (`createdAt`, `updatedAt`, `startedAt`, `lastSavedAt`, `submittedAt`, `markedAt`, audit `at`) must equal the server's `request.time`. The client writes them with `serverTimestamp()`, and the rules reject any client-supplied clock value.

| Collection | Document id | Purpose | Main fields |
|---|---|---|---|
| `users` | Auth uid | Login identity, role, status | `displayName`, `email`, `searchName`, `requestedRole`, `role` (null/admin/teacher/student), `status` (pending/active/suspended/rejected/disabled), `studentId`, `classId` (students), `assignedClassIds`, `assignedSubjectIds` (teachers), `mustChangePassword`, `lastLoginAt`, `approvedBy/At`, `statusReason`, `lastAuditId` |
| `students` | Admission number (e.g. `BS-2026-0001`) | Stable pupil record, independent of the login | names, `searchName`, `gender`, `dateOfBirth`, `currentClassId`, `currentYearId`, `authUid`, guardian fields, `status` |
| `classes` | free id (e.g. `b6a`) | Class/stream | `name`, `level` 1–9, `stage`, `classTeacherUid`, `yearId`, `active` |
| `subjects` | free id | Subject | `name`, `code`, `levels`, `active` |
| `academicYears` | free id | Year | `label` (`2026/2027`), `startDate`, `endDate`, `status` |
| `terms` | free id | Term | `yearId`, `name`, dates, `status` |
| `enrolments` | `{yearId}_{studentId}` | Class per year (history) | `classId`, `status` |
| `teachingAssignments` | `{yearId}_{teacherUid}_{classId}_{subjectId}` | Who teaches what | `active` |
| `gradingSchemes` | free id | Grade bands | `name`, `levels`, `bands[{min,max,grade,remark}]`, `isDefault` |
| `questions` | auto | Question bank (contains answers) | `ownerUid`, `subjectId`, `level`, `type`, `stem`, `options`, `pairs`, `correct`, `acceptedAnswers`, `marks`, `markingGuide`, `status` |
| `media` | auto | Re-encoded images (≤ ~256 KB) | `ownerUid`, `dataUrl` (jpeg/png/webp only), `alt`, `width`, `height`, `bytes` |
| `exams` | auto | Exam metadata and workflow | content fields, `ownerUid`, `startsAt`, `endsAt`, `status`, `resultStatus`, `answersReleased`, `reviewNote`, `approvedBy/At`, `lastAuditId` |
| `examPapers` | = exam id | Questions **without answers** | `questions[]`, `mediaIds[]` |
| `answerKeys` | = exam id | Correct answers and marking guides | `keys{qid: …}` |
| `attempts` | `{examId}_{studentId}` | One sitting, including answers | `uid`, `classId`, `teacherUid`, `status`, `startedAt`, `answers{}`, `flagged[]`, `questionOrder[]`, `lastSavedAt`, `saveCount`, `submittedAt`, `focusLossCount`, `closedAt/By` |
| `results` | `{examId}_{studentId}` | Marks | `teacherUid`, `perQuestion{}`, `autoScore`, `manualScore`, `totalScore`, `maxScore`, `percentage`, `grade`, `remark`, `absent`, `status`, `published` |
| `notifications` | auto | Announcements and messages | `title`, `body`, `audienceType` (all/role/class/user), `audienceValue`, `kind`, `createdBy`, `expiresAt` |
| `auditLogs` | auto | Append-only audit trail | `actorUid`, `actorRole`, `action` (e.g. `user.approve`), `targetType`, `targetId`, `summary`, `at` |
| `settings` | `school`, `system` | School details; current year/term and options | see rules |

## 2. Workflows enforced by the rules

### Exam status (`exams.status`)

```
draft ⇄ (owner edits) ─submit─▶ submitted ─admin─▶ approved ─admin─▶ scheduled ─admin─▶ closed ─admin─▶ archived
                                     └──────admin──────────────────▶ scheduled
submitted/approved ─admin─▶ rejected ─owner edits─▶ draft/submitted
scheduled ─admin─▶ approved   (un-schedule, only before startsAt)
```

- `durationMinutes` and content are locked once an exam leaves draft/rejected.
- The window (`startsAt`, `endsAt`) is set by an admin only. It must be at least as long as the duration, and can't be moved once the exam has started.
- The paper and answer key can be written by the owner only while the exam is in draft/rejected. An admin can also edit them while it is submitted/approved.

### Results (`exams.resultStatus`)

```
none ─owner─▶ marking ─owner─▶ submitted ─admin─▶ approved ─admin─▶ published
                 ▲                 │                  │
                 └──owner── returned ◀──admin─────────┘      published ─admin─▶ approved (unpublish)
```

- Teachers write `results` only while their exam is `marking` or `returned`. Scores must be within range, and `totalScore = autoScore + manualScore`.
- A result becomes visible to its student only when `published == true`. That flag can be set only in the same batch that moves the exam to `published`.
- Answer keys reach students only when results are published **and** `answersReleased` is true, and only for students who have an attempt.

### Attempt timing (trusted time)

- **Start:** allowed only when `startsAt ≤ request.time < endsAt`, the exam is `scheduled`, it targets the student's class, and the student is in `studentIds` if that list is set. Because the attempt id is fixed (`{examId}_{studentId}`) and create is refused if it exists, **a second attempt is impossible**.
- **Deadline:** `min(startedAt + durationMinutes, endsAt)`, plus **60 seconds of grace** for saves already in flight. It is computed inside the rules from the server-stamped `startedAt`, so the device clock is never trusted.
- **Saves:** allowed only before the deadline. `saveCount` must increase, and `lastSavedAt` must be server time.
- **Submission:** sets `submitted` with server time. After that, the student can't change the attempt.
- **Timeout:** after the deadline, the exam owner or an admin may mark an attempt `timed_out`. They can't change its answers.

### Audited admin actions

These admin actions must include an `auditLogs` entry **in the same batch**. The changed document's `lastAuditId` points to it, and the rules check (with `getAfter`) that the entry has the same actor, the same target and `at == request.time`:

- changing another user (approval, role, status, links, profile);
- provisioning a login;
- every exam review, schedule, close and result decision;
- mark corrections;
- settings changes.

Admins can never change their **own** role or status.

## 3. Indexes

`firestore.indexes.json` defines 20 composite indexes for the queries the portals will run, for example a student's own exams (`classId, status, studentIds`, once with `studentIds == null` for whole-class exams and once with `array-contains` for group exams; the rules require one of these filters), a teacher's attempts per exam (`teacherUid, examId, status`), and the audit log by target (`targetType, at desc`).

Automatic indexing is **switched off** for these bulky fields, which are never queried:
- `attempts.answers`, `attempts.questionOrder`
- `examPapers.questions`
- `answerKeys.keys`
- `media.dataUrl`
- `results.perQuestion`
- `questions.stem`

This saves storage and write cost on the free tier.

**Shape of `results.perQuestion`** (written by the marking engine, `public/js/core/marking.js`): one entry per question id, `{ awarded, max, auto, marked, comment }`.
- `auto: true` means the marks come from automatic marking (multiple choice, true/false, multiple response, matching, fill in the blank); `autoScore` is their sum.
- `auto: false` means a teacher mark (short answer, theory, or an automatic mark the teacher changed, which also has `override: true`); `manualScore` is their sum.
- `marked: false` means the teacher still has to confirm or award it (a short-answer suggestion also has `suggested: true` and a `note`).
- `status` is `final` once every entry is marked, otherwise `draft`. A pupil with no handed-in attempt has `absent: true`, an empty `perQuestion` and 0.

## 4. Changes from the approved plan

| Area | Plan | As built | Reason |
|---|---|---|---|
| Teacher scope | Derived from `teachingAssignments` | Also denormalised as `users.assignedClassIds` / `assignedSubjectIds` (admin-maintained) | Rules can check list membership in one lookup; queries stay cheap |
| Attempt deadline | Stored `deadlineAt` | Computed in rules from `startedAt` + duration and `endsAt` | The client cannot know the exact server time to compute a stored deadline |
| Grace period | Configurable in `settings/system` | Fixed at 60 s in the rules | One fewer rule lookup; it can't be changed by tampering with settings |
| Attempts/results ownership | Looked up through the exam | `teacherUid` copied onto attempts and results (checked against the exam on creation) | Firestore list queries can't evaluate per-document lookups |
| Result visibility | One field on the exam | `published` flag on each result, set in the publication batch | Same reason (student result lists); still enforced against the exam |
| Notifications | `audience: {type, value}` | Flat `audienceType` / `audienceValue` | Simpler indexes and rules |
| Reference data | Students read only their own class | Active users can read all classes, subjects, years, terms and grading schemes | Not sensitive; simpler queries |
| Media read | Only through a paper the student can read | Any active user (the plan's stated fallback) | Rules can't iterate lists; **images must never contain answers** |

## 5. Residual risks the rules cannot cover

1. **Answers left in the paper.** Rules can't inspect each element of a list, so they can't prove `examPapers.questions` contains no `correct` field. The paper is compiled by the exam-builder code (Phase 7), which will be unit-tested. The Phase 3 end-to-end test already checks that the seeded paper has no answers.
2. **Per-question marks.** Individual entries inside `perQuestion` aren't validated, but totals are, and the whole set is locked after submission and reviewed by an admin.
3. **Exam metadata for subsets.** If an exam targets only some students in a class (`studentIds`), the rest of the class can still see its title and time, but they can't start it or read its paper.
4. **Audit completeness.** Only the audited actions listed in §2 are guaranteed. Other activity is logged by the app on a best-effort basis.
